package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"errors"
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/sasl/plain"
	"github.com/twmb/franz-go/pkg/sasl/scram"
)

// Match Java's UUID.nameUUIDFromBytes on a little-endian long padded to
// 16 bytes. These IDs are event identifiers, never credentials.
func eventID(id int64) uuid.UUID {
	var buf [16]byte
	binary.LittleEndian.PutUint64(buf[:], uint64(id))
	return uuid.NewMD5(uuid.UUID(buf), nil)
}

func (r *request) enqueue(kind, aggregate string, id, key int64, payload object) {
	if r.topic == "" {
		return
	}
	r.exec(`INSERT INTO outbox_events(topic,event_type,aggregate_type,aggregate_id,org_id,partition_key,payload_json,status,attempts,created_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,'PENDING',0,now())`, r.topic, kind, aggregate, eventID(id), eventID(r.org), strconv.FormatInt(key, 10), payload)
}

type Broker struct{ Servers, Topic, Protocol, Mechanism, Username, Password string }

func envBroker() Broker {
	return Broker{os.Getenv("KAFKA_BOOTSTRAP_SERVERS"), env("KAFKA_TOPIC_ORG_EVENTS", "org.events"), env("KAFKA_SECURITY_PROTOCOL", "PLAINTEXT"), env("KAFKA_SASL_MECHANISM", "PLAIN"), os.Getenv("KAFKA_SASL_USERNAME"), secret("KAFKA_SASL_PASSWORD")}
}
func (b Broker) client(consume bool) (*kgo.Client, error) {
	topic := b.Topic
	brokers := strings.Split(b.Servers, ",")
	for i, s := range brokers {
		brokers[i] = strings.TrimSpace(s)
		if brokers[i] == "" {
			return nil, errors.New("Set KAFKA_BOOTSTRAP_SERVERS")
		}
	}
	opts := []kgo.Opt{kgo.SeedBrokers(brokers...), kgo.ClientID(env("KAFKA_CLIENT_ID", "workly-backend")), kgo.AllowAutoTopicCreation()}
	if consume {
		opts = append(opts, kgo.ConsumerGroup(env("KAFKA_CONSUMER_GROUP_ID", "workly-notifications")), kgo.ConsumeTopics(topic), kgo.AutoCommitMarks())
	}
	proto := strings.ToUpper(b.Protocol)
	switch proto {
	case "SSL", "SASL_SSL":
		cfg := &tls.Config{MinVersion: tls.VersionTLS12}
		if path := os.Getenv("KAFKA_CA_FILE"); path != "" {
			pem, err := os.ReadFile(path)
			cfg.RootCAs = x509.NewCertPool()
			if err != nil || !cfg.RootCAs.AppendCertsFromPEM(pem) {
				return nil, errors.New("Cannot load KAFKA_CA_FILE")
			}
		}
		opts = append(opts, kgo.DialTLSConfig(cfg))
	case "PLAINTEXT", "SASL_PLAINTEXT":
	default:
		return nil, errors.New("Invalid KAFKA_SECURITY_PROTOCOL")
	}
	if strings.HasPrefix(proto, "SASL_") {
		user, pass := b.Username, b.Password
		if user == "" || pass == "" {
			return nil, errors.New("Set Kafka SASL username and password")
		}
		auth := scram.Auth{User: user, Pass: pass}
		switch strings.ToUpper(b.Mechanism) {
		case "PLAIN":
			opts = append(opts, kgo.SASL(plain.Auth{User: user, Pass: pass}.AsMechanism()))
		case "SCRAM-SHA-256":
			opts = append(opts, kgo.SASL(auth.AsSha256Mechanism()))
		case "SCRAM-SHA-512":
			opts = append(opts, kgo.SASL(auth.AsSha512Mechanism()))
		default:
			return nil, errors.New("Unsupported Kafka SASL mechanism")
		}
	}
	return kgo.NewClient(opts...)
}

func (a *app) publish(ctx context.Context, client *kgo.Client) {
	interval := time.Duration(number("OUTBOX_POLL_MS", 1000)) * time.Millisecond
	batch := number("OUTBOX_BATCH_SIZE", 50)
	attempts := number("OUTBOX_MAX_ATTEMPTS", 5)
	timeout := time.Duration(number("KAFKA_SEND_TIMEOUT_SECONDS", 30)) * time.Second
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for i := 0; i < batch; i++ {
				var sent bool
				err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
					var err error
					sent, err = publishNext(ctx, tx, client, attempts, timeout)
					return err
				})
				if !sent || err != nil {
					if err != nil && !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
						log.Printf("Outbox: %v", err)
					}
					break
				}
			}
		}
	}
}

// The broker acknowledgement precedes commit. Consumers should deduplicate
// by eventType and aggregateId if a crash occurs between those operations.
func publishNext(ctx context.Context, tx pgx.Tx, client *kgo.Client, maxAttempts int, timeout time.Duration) (bool, error) {
	var id int64
	var topic, key string
	var envelope []byte
	err := tx.QueryRow(ctx, `SELECT id,topic,partition_key,jsonb_build_object('eventType',event_type,'orgId',org_id,
 'aggregateType',aggregate_type,'aggregateId',aggregate_id,'timestamp',created_at,'payload',payload_json)
 FROM outbox_events WHERE status='PENDING' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id, &topic, &key, &envelope)
	if err != nil {
		return false, err
	}
	send, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	err = client.ProduceSync(send, &kgo.Record{Topic: topic, Key: []byte(key), Value: envelope}).FirstErr()
	if err != nil {
		log.Printf("Kafka delivery failed for outbox event %d: %v", id, err)
		_, err = tx.Exec(ctx, `UPDATE outbox_events SET attempts=attempts+1,last_error=left($1,255),
   status=CASE WHEN attempts+1 >= $2 THEN 'FAILED' ELSE 'PENDING' END WHERE id=$3`, err.Error(), maxAttempts, id)
		return false, err
	}
	_, err = tx.Exec(ctx, "UPDATE outbox_events SET status='PUBLISHED',published_at=now(),last_error=NULL WHERE id=$1", id)
	return err == nil, err
}

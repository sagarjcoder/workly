package main

import (
	"context"
	"encoding/json"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/twmb/franz-go/pkg/kgo"
)

// Use the same queries during writes and when consuming events left by a
// previous deployment. Resolve recipients and links from the local database.
const notifyInvite = `INSERT INTO notifications(user_id,type,message,action_event,action_payload,created_at)
 SELECT u.id,'INVITE_RECEIVED',
   left(format('You have been invited to %s as %s. Invitation expires at %s.',o.name,i.invited_role,i.expires_at),255),
   'ORG_INVITE',jsonb_build_object('organizationId',i.org_id,'organizationName',o.name,
   'inviteId',i.id,'inviteToken',i.token,'acceptUrl','/invite/'||i.token,
   'invitedRole',i.invited_role,'expiresAt',i.expires_at),now()
 FROM invites i JOIN users u ON i.invited_email=u.email JOIN organizations o ON o.id=i.org_id
 WHERE i.id=$1 AND i.status='PENDING' AND i.expires_at>now()
 AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id=u.id AND n.type='INVITE_RECEIVED'
   AND n.action_payload->>'inviteId'=i.id::text)`

const notifyComment = `INSERT INTO notifications(user_id,type,message,action_event,action_payload,issue_id,comment_id,created_at)
 SELECT m.user_id,'ISSUE_COMMENTED',left(u.name||' commented on issue: '||i.title,255),
   'ISSUE_COMMENT',jsonb_build_object('issueId',i.id,'projectId',i.project_id,'commentId',c.id,
   'issueTitle',i.title,'issueUrl',format('/app/orgs/%s/projects/%s/issues/%s',p.org_id,p.id,i.id)),i.id,c.id,now()
 FROM comments c JOIN issues i ON i.id=c.issue_id JOIN projects p ON p.id=i.project_id
 JOIN users u ON u.id=c.author_user_id JOIN project_members m ON m.project_id=i.project_id
 WHERE c.id=$1 AND m.user_id<>c.author_user_id AND m.user_id IN (i.reporter_user_id,i.assignee_user_id)
 AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id=m.user_id AND n.type='ISSUE_COMMENTED'
   AND n.action_payload->>'commentId'=c.id::text)`

func (a *app) consume(ctx context.Context, client *kgo.Client) {
	for ctx.Err() == nil {
		fetches := client.PollRecords(ctx, 50)
		if ctx.Err() != nil {
			return
		}
		for _, e := range fetches.Errors() {
			log.Printf("Kafka consumer: %v", e.Err)
		}
		for _, record := range fetches.Records() {
			for ctx.Err() == nil {
				if err := a.receive(ctx, record.Value); err == nil {
					client.MarkCommitRecords(record)
					break
				} else {
					log.Printf("Retrying Kafka notification: %v", err)
					select {
					case <-ctx.Done():
						return
					case <-time.After(time.Second):
					}
				}
			}
		}
	}
}

func (a *app) receive(ctx context.Context, raw []byte) error {
	var event struct {
		EventType string
		Payload   struct {
			InviteID  int64 `json:"invite_id"`
			CommentID int64 `json:"comment_id"`
		}
	}
	if json.Unmarshal(raw, &event) != nil {
		return nil
	}
	var query string
	var id int64
	switch event.EventType {
	case "ORG_MEMBER_INVITED":
		query, id = notifyInvite, event.Payload.InviteID
	case "ISSUE_COMMENTED":
		query, id = notifyComment, event.Payload.CommentID
	default:
		return nil
	}
	if id <= 0 {
		return nil
	}
	return pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", -id); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, query, id)
		return err
	})
}

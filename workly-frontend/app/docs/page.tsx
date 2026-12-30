import { CommandBlock } from "@/components/public/command-block";
import { PublicFrame, REPOSITORY } from "@/components/public/frame";

export default function DocsPage() {
  return (
    <PublicFrame>
      <div className="public-section mx-auto grid max-w-[820px] gap-4 px-6">
        <h1 className="text-[34px]">Install Workly</h1>
        <p>
          Install Git and Docker with Compose 2.24 or newer. The first build downloads dependencies. You only need to
          expose one port.
        </p>
        <h2 className="mt-5">Start the stack</h2>
        <CommandBlock>{`git clone ${REPOSITORY}.git\ncd workly\ndocker compose up -d --build --wait`}</CommandBlock>
        <p>
          Open <b>http://localhost:3000/setup</b> locally or use an HTTPS connection to your server. Copy the private operator key from the VM.
        </p>
        <CommandBlock>docker compose exec backend cat /var/lib/workly/setup-key</CommandBlock>
        <p>Select PostgreSQL, connect an optional SMTP server or Kafka broker, and create the workspace owner. New installations default to invitations only.</p>
        <p>Server operators can open <a className="text-link" href="/admin">Server administration</a> with their private operator key to monitor usage, backups, branding and activity.</p>
        <h2 className="mt-5">Use your own services</h2>
        <p>
          For managed PostgreSQL, start the application stack alone and enter your URL in setup. You can also set <code>DATABASE_URL</code> in <code>.env</code>.
        </p>
        <CommandBlock>docker compose -f compose.app.yml up -d --build --wait</CommandBlock>
        <p>
          Notifications work without Kafka. To publish invite and comment events to your own broker, set{" "}
          <code>KAFKA_BOOTSTRAP_SERVERS</code>. To run Kafka next to Workly, add its Compose file.
        </p>
        <CommandBlock>docker compose -f docker-compose.yml -f compose.kafka.yml up -d --build --wait</CommandBlock>
        <div className="mt-5 grid gap-1 rounded-lg bg-[var(--amber-soft)] px-4 py-3.5">
          <b>Before you expose the service</b>
          <p>
            Your SMTP server delivers signup and recovery codes. Without SMTP, share invitations privately. Keep Workly behind a trusted network or an
            access gateway. Set up HTTPS, secure cookies and database backups.{" "}
            <a className="text-link" href={`${REPOSITORY}/blob/main/DEPLOYMENT.md`}>Read the deployment guide</a>
          </p>
        </div>
      </div>
    </PublicFrame>
  );
}

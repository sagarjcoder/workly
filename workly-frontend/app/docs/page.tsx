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
          Open <b>http://localhost:3000</b>, or use the address of your server on a private network. Register an account,
          create a project and invite your teammates. Workly stores data and generated secrets in Docker volumes.
        </p>
        <h2 className="mt-5">Use your own services</h2>
        <p>
          For managed PostgreSQL, set <code>DATABASE_URL</code> in <code>.env</code> and run the application stack alone.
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
            Registration is open and Workly does not verify email addresses. Keep it behind a trusted network or an
            access gateway. Set up HTTPS, secure cookies and database backups.{" "}
            <a className="text-link" href={`${REPOSITORY}/blob/main/DEPLOYMENT.md`}>Read the deployment guide</a>
          </p>
        </div>
      </div>
    </PublicFrame>
  );
}

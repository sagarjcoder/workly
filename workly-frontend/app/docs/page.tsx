import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import Link from "next/link";

const repo = "https://github.com/sagarjcoder/workly";

export default function DocsPage() {
  return (
    <>
      <Navbar />
      <main className="mx-auto max-w-3xl space-y-10 px-6 py-16 leading-relaxed">
        <header className="space-y-4">
          <p className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Installation</p>
          <h1 className="font-display text-4xl font-bold">Host Workly on your own machine</h1>
          <p>Install Git and Docker with Compose v2.24 or newer. The first build downloads dependencies. You only need to expose one port.</p>
        </header>
        <section className="space-y-4">
          <h2 className="text-2xl font-semibold">Start the stack</h2>
          <pre className="overflow-auto rounded-xl border bg-muted p-5 text-sm"><code>{`git clone https://github.com/sagarjcoder/workly.git
cd workly
docker compose up -d --build --wait`}</code></pre>
          <p>Open <code>http://localhost:3000</code> or use your VM’s address on a private network. Register an account, create a project and invite your teammates. Workly stores data and generated secrets in Docker volumes.</p>
        </section>
        <section className="space-y-4">
          <h2 className="text-2xl font-semibold">Use your own services</h2>
          <p>For managed PostgreSQL, set <code>DATABASE_URL</code> in <code>.env</code> and run the application stack alone.</p>
          <pre className="overflow-auto rounded-xl border bg-muted p-5 text-sm"><code>docker compose -f compose.app.yml up -d --build --wait</code></pre>
          <p>Notifications work without Kafka. Set <code>KAFKA_BOOTSTRAP_SERVERS</code> to publish invite and comment events to your broker.</p>
        </section>
        <section className="space-y-4">
          <h2 className="text-2xl font-semibold">Before inviting your team</h2>
          <p>Keep registration behind a trusted network or access gateway. Configure HTTPS, secure cookies and database backups.</p>
          <Link className="underline underline-offset-4" href={repo + "/blob/main/DEPLOYMENT.md"}>Read the deployment guide</Link>
        </section>
      </main>
      <Footer />
    </>
  );
}

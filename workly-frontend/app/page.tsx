import Link from "next/link";
import { BoardPreview } from "@/components/public/board-preview";
import { CommandBlock } from "@/components/public/command-block";
import { PublicFrame, REPOSITORY } from "@/components/public/frame";

const FEATURES = [
  ["Boards that fit your process", "Name columns for your workflow. Drag issues between them, or edit many at once in the list."],
  ["Sprint planning", "Set a goal, estimate in story points and see how much is done before the sprint ends."],
  ["My work", "Every issue assigned to you, across all projects, in order of due date."],
  ["Issues with detail", "Break work into subtasks. Add labels, priorities, due dates and comments."],
  ["Clear workload", "See who has too many open issues before a deadline slips."],
  ["Access control", "Organize people into workspaces and choose who can see each project."],
];

export default function HomePage() {
  return (
    <PublicFrame>
      <div className="hero public-pad">
        <h1>Project management you can host anywhere</h1>
        <p>
          Workly is open-source project management for small teams and larger organizations. Plan sprints, assign issues
          and track progress on your own infrastructure.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Link className="btn btn-lg btn-light" href="/register">Create account</Link>
          <Link className="btn btn-lg btn-outline-light" href="/docs">Read the installation docs</Link>
        </div>
        <div className="mt-11">
          <BoardPreview />
        </div>
      </div>
      <section id="features" className="public-section public-pad">
        <h2>Everything a team needs to plan work and finish it</h2>
        <div className="features">
          {FEATURES.map(([title, text]) => (
            <div key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="public-section public-pad install">
        <div>
          <h2>Three commands to run it</h2>
          <p className="mt-3">
            You need Git and Docker with Compose 2.24 or newer. A team of 10 to 20 can start with one machine and a
            PostgreSQL database. Your data stays on your server.
          </p>
        </div>
        <CommandBlock>{`git clone ${REPOSITORY}.git\ncd workly\ndocker compose up -d --build --wait`}</CommandBlock>
      </section>
    </PublicFrame>
  );
}

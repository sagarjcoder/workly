import type { ReactNode } from "react";
import { dueText, daysUntil, formatDay, plural } from "@/lib/format";
import { isBlockedColumn, isOpen, PRIORITIES, priorityLabel, priorityRank, STATUSES, statusForColumn } from "@/lib/issues";
import type { IssueResponse, IssueStatus, LabelResponse, Priority, ProjectResponse } from "@/lib/types";

/* Small shared pieces. Every one also has text or a label, so color is never the only signal. */

const AVATAR_HUES = [205, 25, 280, 150, 340, 95, 235, 55];
const PROJECT_HUES = [215, 300, 150, 60, 20, 255];

export function Avatar({ id, name, size = 22 }: { id?: number | null; name?: string; size?: number }) {
  if (!id) return <span className="avatar avatar-none" style={{ width: size, height: size }} aria-hidden />;
  const hue = AVATAR_HUES[id % AVATAR_HUES.length];
  const initials = (name ?? "?").trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  return (
    <span
      className="avatar"
      title={name}
      aria-hidden
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `oklch(0.87 0.055 ${hue})`,
        color: `oklch(0.33 0.08 ${hue})`,
      }}
    >
      {initials}
    </span>
  );
}

export function ProjectCode({ project }: { project: Pick<ProjectResponse, "id" | "slug" | "name"> }) {
  const hue = PROJECT_HUES[project.id % PROJECT_HUES.length];
  return (
    <span
      className="project-code"
      title={project.name}
      aria-hidden
      style={{ background: `oklch(0.88 0.06 ${hue})`, color: `oklch(0.32 0.09 ${hue})` }}
    >
      {project.slug.slice(0, 3).toUpperCase()}
    </span>
  );
}

const STATUS_SHAPES: Record<IssueStatus, ReactNode> = {
  TO_DO: <circle cx="8" cy="8" r="6" fill="none" stroke="var(--text-faint)" strokeWidth="1.6" />,
  IN_PROGRESS: (
    <>
      <circle cx="8" cy="8" r="6" fill="none" stroke="var(--amber)" strokeWidth="1.6" />
      <path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="var(--amber)" />
    </>
  ),
  IN_REVIEW: (
    <>
      <circle cx="8" cy="8" r="6" fill="none" stroke="var(--violet)" strokeWidth="1.6" />
      <path d="M8 4.5a3.5 3.5 0 1 1-3.5 3.5H8z" fill="var(--violet)" />
    </>
  ),
  DONE: (
    <>
      <circle cx="8" cy="8" r="6.8" fill="var(--green)" />
      <path d="m5 8.2 2.2 2.2L11 6" fill="none" stroke="var(--background)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
};

/** The icon follows the column name. Custom columns get a dashed ring, blocked ones a red bar. */
export function StatusIcon({ column, status }: { column?: string; status?: IssueStatus }) {
  const known = column === undefined ? status : statusForColumn(column);
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden>
      {known ? (
        STATUS_SHAPES[known]
      ) : isBlockedColumn(column) ? (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke="var(--red)" strokeWidth="1.6" />
          <path d="M5 8h6" stroke="var(--red)" strokeWidth="2" />
        </>
      ) : (
        <circle cx="8" cy="8" r="6" fill="none" stroke="var(--text-muted)" strokeWidth="1.6" strokeDasharray="2.2 2" />
      )}
    </svg>
  );
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  const rank = priorityRank(priority);
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden>
      {rank === 0 ? (
        <>
          <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="var(--red)" />
          <path d="M8 4.5v4M8 11.2v.1" stroke="var(--background)" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : rank === PRIORITIES.length - 1 ? (
        <path d="M3 8h2M7 8h2M11 8h2" stroke="var(--text-faint)" strokeWidth="1.7" />
      ) : (
        [0, 1, 2].map((bar) => (
          <rect
            key={bar}
            x={2 + bar * 4.3}
            y={9 - bar * 3.2}
            width="3"
            height={5 + bar * 3.2}
            rx="1"
            fill={bar < 4 - rank ? "var(--text-2)" : "var(--border-strong)"}
          />
        ))
      )}
      <title>{priorityLabel(priority)}</title>
    </svg>
  );
}

export const Swatch = ({ color, size = 8 }: { color: string; size?: number }) => (
  <i className="swatch" style={{ background: color, width: size, height: size }} />
);

export const LabelChips = ({ labels }: { labels: LabelResponse[] }) =>
  labels.map((label) => (
    <span className="chip" key={label.id}>
      <Swatch color={label.color} />
      {label.name}
    </span>
  ));

export function DueDate({ issue }: { issue: IssueResponse }) {
  if (!issue.dueDate) return <span className="due" />;
  const days = daysUntil(issue.dueDate);
  const tone = !isOpen(issue) ? undefined : days < 0 ? "late" : days < 2 ? "soon" : undefined;
  return (
    <span
      className="due"
      data-tone={tone}
      title={`Due ${formatDay(issue.dueDate, { weekday: "long", month: "long", day: "numeric" })}`}
    >
      {dueText(issue.dueDate)}
    </span>
  );
}

export const Points = ({ value }: { value: number }) => (
  <span className="points" title={plural(value, "point")}>
    {value}
  </span>
);

/** Share of issues in each status. */
export function StatusMeter({ issues }: { issues: IssueResponse[] }) {
  const counts = STATUSES.map((s) => ({ ...s, count: issues.filter((i) => i.status === s.id).length }));
  return (
    <div className="meter" role="img" aria-label={counts.map((s) => `${s.count} ${s.label}`).join(", ")}>
      {counts.map(
        (s) =>
          s.count > 0 && (
            <i key={s.id} title={`${s.label}: ${s.count}`} style={{ width: `${(s.count / issues.length) * 100}%`, background: s.color }} />
          )
      )}
    </div>
  );
}

export const PointsMeter = ({ done, total }: { done: number; total: number }) => (
  <div className="meter" role="img" aria-label={`${done} of ${total} points done`}>
    <i style={{ width: `${total ? (done / total) * 100 : 0}%`, background: "var(--green)" }} />
  </div>
);

export const StatusLegend = () => (
  <span className="flex flex-wrap gap-3.5">
    {STATUSES.map((s) => (
      <span className="chip" key={s.id}>
        <Swatch color={s.color} />
        {s.label}
      </span>
    ))}
  </span>
);

export const RoleTag = ({ role }: { role: string }) => (
  <span className={`tag ${role === "OWNER" ? "tag-accent" : ""}`}>{role.charAt(0) + role.slice(1).toLowerCase()}</span>
);

export const Person = ({ id, name, email, you }: { id: number; name: string; email: string; you?: boolean }) => (
  <span className="row">
    <Avatar id={id} name={name} size={28} />
    <span>
      <span className="font-medium">{name}</span>
      {you && <span className="text-muted"> (you)</span>}
      <span className="text-muted block">{email}</span>
    </span>
  </span>
);

export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="empty">
    <b>{title}</b>
    {children}
    {action && <div>{action}</div>}
  </div>
);

interface SectionProps {
  title: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}

export const Section = ({ title, note, action, children }: SectionProps) => (
  <section className="section">
    <div className="section-head">
      <h2>{title}</h2>
      {note !== undefined && <span>{note}</span>}
      <span className="flex-1" />
      {action}
    </div>
    {children}
  </section>
);

export const Loading = ({ rows = 6 }: { rows?: number }) => (
  <div className="grid gap-3" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, row) => (
      <div key={row} className="skeleton h-6" style={{ width: `${92 - ((row * 17) % 40)}%` }} />
    ))}
  </div>
);

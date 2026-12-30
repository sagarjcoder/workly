import { Ellipsis } from "lucide-react";
import type { Priority } from "@/lib/types";
import { Avatar, Points, PriorityIcon, ProjectCode, StatusIcon, Swatch } from "@/components/ui/pieces";

interface SampleCard {
  key: number;
  title: string;
  priority: Priority;
  person: string;
  points: number;
  due: string;
  tone?: "late" | "soon";
  labels: [string, string][];
}

const HARDWARE: [string, string] = ["Hardware", "#a86200"];
const TRAINING: [string, string] = ["Training", "#28794a"];
const INTEGRATION: [string, string] = ["Integration", "#6549bd"];
const SAFETY: [string, string] = ["Safety", "#bf2f2f"];
const PEOPLE = ["Maya Lindqvist", "Daniel Okafor", "Priya Raman", "Tomás Herrera", "Grace Mbeki"];

/* Fixed sample text. This page is built ahead of time, so it must not depend on today's date. */
const COLUMNS: [string, SampleCard[]][] = [
  ["To Do", [
    { key: 105, title: "Agree forklift exclusion zones with site safety", priority: "HIGHEST", person: PEOPLE[0], points: 2, due: "Today", tone: "soon", labels: [SAFETY] },
    { key: 106, title: "Load test the receiving screen with 40 concurrent users", priority: "MEDIUM", person: PEOPLE[4], points: 5, due: "Thu 14", labels: [INTEGRATION] },
    { key: 109, title: "Record a two-minute video on scanning damaged goods", priority: "LOW", person: PEOPLE[1], points: 3, due: "Fri 15", labels: [TRAINING] },
  ]],
  ["In Progress", [
    { key: 101, title: "Print and fix bin labels for aisles A to F", priority: "HIGH", person: PEOPLE[0], points: 5, due: "Today", tone: "soon", labels: [HARDWARE] },
    { key: 103, title: "Map old stock codes to the new item catalogue", priority: "HIGH", person: PEOPLE[1], points: 8, due: "Tue 12", labels: [INTEGRATION] },
    { key: 107, title: "Replace the damaged label printer in the returns area", priority: "MEDIUM", person: PEOPLE[2], points: 2, due: "Wed 13", labels: [HARDWARE] },
  ]],
  ["Blocked", [
    { key: 102, title: "Handheld scanners drop Wi-Fi between loading bays 3 and 4", priority: "HIGHEST", person: PEOPLE[3], points: 8, due: "May 8", tone: "late", labels: [HARDWARE, INTEGRATION] },
  ]],
  ["In Review", [
    { key: 104, title: "Write the goods-in walkthrough for the morning shift", priority: "MEDIUM", person: PEOPLE[0], points: 3, due: "Tomorrow", tone: "soon", labels: [TRAINING] },
    { key: 108, title: "Sign off the scanner charging station layout", priority: "LOW", person: PEOPLE[3], points: 1, due: "Tue 12", labels: [HARDWARE] },
  ]],
];

/** A still picture of a board, drawn with the same styles as the app. */
export function BoardPreview() {
  return (
    <div className="preview" aria-hidden>
      <div className="row border-line border-b px-6 py-3">
        <ProjectCode project={{ id: 1, name: "Depot rollout", slug: "depot-rollout" }} />
        <b className="text-base">Depot rollout</b>
        <span className="flex-1" />
        <span className="avatar-filter wide-only">
          {PEOPLE.map((name, index) => <Avatar key={name} id={index + 1} name={name} size={26} />)}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        <div className="board">
          {COLUMNS.map(([name, cards]) => (
            <div className="column" key={name}>
              <div className="column-head">
                <StatusIcon column={name} />
                {name}
                <span>{cards.length}</span>
              </div>
              <div className="cards">
                {cards.map((card) => (
                  <div className="card" key={card.key}>
                    <span className="card-title">{card.title}</span>
                    <div className="card-labels">
                      {card.labels.map(([label, color]) => (
                        <span className="chip" key={label}><Swatch color={color} />{label}</span>
                      ))}
                    </div>
                    <div className="card-meta">
                      <span className="key">WRK-{card.key}</span>
                      <PriorityIcon priority={card.priority} />
                      <Points value={card.points} />
                      <span className="due" data-tone={card.tone}>{card.due}</span>
                      <span className="flex-1" />
                      <Ellipsis size={16} />
                      <Avatar id={PEOPLE.indexOf(card.person) + 1} name={card.person} size={24} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

"use client";

import { PlanningSettings } from '@/components/issues/planning';
import { ProjectData } from "@/components/issues/issue-tools";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useCreateLabel, useDeleteLabel, useDeleteProject, useLabels, useUpdateLabel, useUpdateProject } from "@/hooks/use-queries";
import { useProject } from "@/hooks/use-project";
import { plural } from "@/lib/format";
import type { LabelResponse } from "@/lib/types";
import { MenuItem, useMenu } from "@/components/ui/menu";
import { useConfirm } from "@/components/ui/modal";
import { NameForm } from "@/components/ui/name-form";
import { Section, Swatch } from "@/components/ui/pieces";
import { useWorkspace } from "@/components/workspace";

const COLORS = [
  ["#0e5a73", "Petrol"],
  ["#a83a78", "Pink"],
  ["#6549bd", "Violet"],
  ["#28794a", "Green"],
  ["#a86200", "Amber"],
  ["#bf2f2f", "Red"],
  ["#586771", "Gray"],
];

/** Every project member manages labels. Only organization admins rename or delete the project. */
export default function ProjectSettingsPage() {
  const { orgId, projectId, project, issues } = useProject();
  const { canManage } = useWorkspace();
  const update = useUpdateProject();
  const remove = useDeleteProject();
  const confirm = useConfirm();
  const router = useRouter();
  if (!project) return null;

  return (
    <div className="page-body">
      <div className="max-w-[560px]">
        {canManage && (
          <div className="mb-8">
            <NameForm
              label="Project name"
              name={project.name}
              maxLength={120}
              button="Save name"
              busy={update.isPending}
              onSave={(name) => update.mutate({ orgId, projectId, name })}
            />
          </div>
        )}
        <Labels />
        {canManage && <PlanningSettings projectId={projectId} />}
        <ProjectData projectId={projectId} />
        {canManage && (
          <section className="border-line mt-10 grid justify-items-start gap-1 border-t pt-4">
            <h2>Delete project</h2>
            <p className="text-muted mb-2">This permanently deletes the board, its issues and its sprints.</p>
            <button
              className="btn btn-danger"
              onClick={() =>
                confirm({
                  title: `Delete ${project.name}?`,
                  text: `You cannot undo this. Workly permanently deletes ${plural(issues.length, "issue")} in this project.`,
                  action: "Delete project",
                  danger: true,
                  // This page closes as soon as the list reloads, and callbacks given to mutate() then never run.
                  onConfirm: () =>
                    remove.mutateAsync({ orgId, projectId }).then(() => router.push(`/app/orgs/${orgId}/projects`), () => {}),
                })
              }
            >
              Delete project
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

function Labels() {
  const { orgId, projectId } = useProject();
  const { data = [] } = useLabels(orgId, projectId);
  const labels = data as LabelResponse[];
  const create = useCreateLabel();
  const [name, setName] = useState("");
  return (
    <Section title="Labels" note="Use labels to group issues in this project.">
      <div className="rows">
        {labels.map((label) => (
          // The key includes the name, so a rejected rename goes back to the saved one.
          <LabelRow key={`${label.id}:${label.name}`} label={label} />
        ))}
      </div>
      <form
        className="row mt-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { orgId, projectId, name: name.trim(), color: COLORS[labels.length % COLORS.length][0] },
            { onSuccess: () => setName("") }
          );
        }}
      >
        <input className="input" aria-label="New label" placeholder="New label" required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={create.isPending}>Add label</button>
      </form>
    </Section>
  );
}

function LabelRow({ label }: { label: LabelResponse }) {
  const { orgId, projectId, issues } = useProject();
  const update = useUpdateLabel();
  const remove = useDeleteLabel();
  const confirm = useConfirm();
  const openMenu = useMenu();
  const [name, setName] = useState(label.name);
  const used = issues.filter((i) => i.labels.some((l) => l.id === label.id)).length;

  const save = () => {
    const next = name.trim();
    if (!next) setName(label.name);
    else if (next !== label.name) {
      update.mutate({ orgId, projectId, labelId: label.id, name: next }, { onError: () => setName(label.name) });
    }
  };

  return (
    <div className="plain-row min-h-[38px] py-0">
      <button
        className="glyph-btn"
        title="Change color"
        aria-label={`Change color of ${label.name}`}
        onClick={(e) =>
          openMenu(
            e.currentTarget,
            COLORS.map(([color, colorName]) => (
              <MenuItem
                key={color}
                icon={<Swatch color={color} size={14} />}
                checked={color === label.color.toLowerCase()}
                onSelect={() => update.mutate({ orgId, projectId, labelId: label.id, color })}
              >
                {colorName}
              </MenuItem>
            ))
          )
        }
      >
        <Swatch color={label.color} size={14} />
      </button>
      <input
        className="input h-7 flex-1 border-transparent bg-transparent"
        aria-label={`Name of ${label.name}`}
        maxLength={50}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <span className="text-muted">{plural(used, "issue")}</span>
      <button
        className="icon-btn"
        aria-label={`Delete label ${label.name}`}
        onClick={() =>
          confirm({
            title: `Delete label “${label.name}”?`,
            text: "Workly removes it from every issue in this project.",
            action: "Delete label",
            danger: true,
            onConfirm: () => remove.mutate({ orgId, projectId, labelId: label.id }),
          })
        }
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}

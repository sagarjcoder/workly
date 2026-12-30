# Try Workly with your team

When creating a workspace, choose the demo option to start with sample projects. You can also pick a template when creating a project. Every example lives in your own PostgreSQL database and can be edited normally.

## Plan a launch

1. Open the project’s **Settings** and find **Planning & automation**. Create a milestone for internal review and a release with a target date. Add a text field for a customer or a checkbox for approval.
2. Open an issue and expand **Links, files & time · Planning**. Set its start date, due date and milestone. Add other project members under **Additional assignees**. The primary assignee remains responsible.
3. Use **Plan** to see deadlines on the calendar. On mobile, the calendar becomes an agenda. Switch to **Timeline** to see start and due dates across the month. Select a row to edit an issue. Unscheduled work appears below.
4. Use **Reports** to compare open points, overdue issues, workload, progress and release targets. Workload counts a shared issue for each participant. The overall count includes the issue once.
5. Choose **Customize dashboard** to save a private selection of widgets. Use **Views** to save and reuse filters separately.

## Reuse work

Workspace owners and administrators can save an issue as a shared template from the planning section. The template copies its title, description, type and priority. Choose it in **New issue**.

For routine tasks, select a repeat interval and first occurrence. The original holds the schedule. On each occurrence Workly creates one new issue in the first open column, due that day, with the original’s assignees, labels and custom fields. Set the first occurrence to the date of the *next* task. Choosing today creates an additional task today. Archiving pauses the schedule. Choose **Never** and save to cancel it.

Schedules use UTC. After downtime Workly creates one catch-up issue and advances to the next future date. Monthly repeats use the last valid day when the following month is shorter.

## Automate reminders

In project settings, create a rule with a descriptive name, such as “Review this deadline”. Choose the event for an open issue due within a day, then notify assignees. Members receive the rule name and issue title in their Workly inbox once per rule, issue and due date.

Other events include creation, completion, highest priority and linked merges. Actions can notify project admins, the reporter or assignees, or raise priority. A merge rule can finish an issue if the board has a Done column and the operator has [configured repository events](operations.md#repository-events).

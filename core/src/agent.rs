//! What agents use: the `openboard` command and its MCP server (`openboard mcp`) both call `call`
//! with a tool name and JSON arguments, and get JSON back. Everything goes through `ProjectStore`, so
//! agents follow the same rules as the app and every edit lands in the task's history.
//!
//! Agents name things the way people see them: projects by key (`WEB`), tasks by id (`WEB-12`), lanes
//! by name or status ("In Progress", "doing"), labels and modules by name.

use std::sync::Arc;

use serde_json::{Map, Value, json};

use crate::error::CoreError;
use crate::evidence;
use crate::model::{
    Lane, Module, Priority, Project, TaskItem, TaskKind, TaskLabel, TaskStatus, required_text, validate_date,
};
use crate::store::{ProjectStore, Relations};

const AGENTS_MD: &str = include_str!("../../AGENTS.md");
/// Where the guide ends in `AGENTS.md`; what follows is for people and agents changing OpenBoard's code.
const GUIDE_END: &str = "<!-- The app's built-in guide";

/// The guide for agents, shown by `openboard help` and sent to MCP clients when they connect: the
/// first part of `AGENTS.md`, up to its marker line.
pub fn guide() -> &'static str {
    AGENTS_MD.split(GUIDE_END).next().unwrap_or(AGENTS_MD).trim_end()
}

/// One tool: its name, what it does, and its JSON Schema, for `tools/list`.
pub struct Tool {
    pub name: &'static str,
    pub description: &'static str,
    pub schema: fn() -> Value,
}

/// The tools MCP clients see. Deleting is left out on purpose: agents archive, which the user can undo
/// in the app. The command has `delete` with `--yes`.
pub const TOOLS: &[Tool] = &[
    Tool {
        name: "list_projects",
        description: "List the projects with their keys (WEB in WEB-12), task counts, lanes, labels, and modules.",
        schema: || json!({ "type": "object", "properties": {} }),
    },
    Tool {
        name: "list_tasks",
        description: "List a project's work items, optionally only one status or lane, label, module, parent, or only blocked or unblocked ones, or only ones without evidence. Done items are left out unless include_done is true.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Project key, like WEB" },
                    "status": { "type": "string", "description": "Lane name or status: backlog, todo, doing, done" },
                    "label": { "type": "string" },
                    "module": { "type": "string" },
                    "parent": { "type": "string", "description": "Only the sub-items of this task id" },
                    "blocked": { "type": "boolean", "description": "true: only blocked items. false: only items nothing blocks" },
                    "no_evidence": { "type": "boolean", "description": "Only items with no evidence. With status done: finished work without proof" },
                    "include_done": { "type": "boolean" },
                    "archived": { "type": "boolean", "description": "List the archived work items instead" }
                },
                "required": ["project"]
            })
        },
    },
    Tool {
        name: "get_task",
        description: "Get one work item by id (WEB-12), with its notes, its parent, sub-items and blockers, its evidence, and its change history.",
        schema: || json!({ "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }),
    },
    Tool {
        name: "search_tasks",
        description: "Search work items in every project. Every word must match the title, notes, id, labels, module, or project.",
        schema: || {
            json!({
                "type": "object",
                "properties": { "query": { "type": "string" }, "limit": { "type": "integer" } },
                "required": ["query"]
            })
        },
    },
    Tool {
        name: "create_task",
        description: "Create a work item. Lands in the first To Do lane unless status names another lane.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "project": { "type": "string", "description": "Project key, like WEB" },
                    "title": { "type": "string" },
                    "notes": { "type": "string" },
                    "status": { "type": "string", "description": "Lane name or status: backlog, todo, doing, done" },
                    "priority": { "type": "string", "enum": ["none", "low", "medium", "high", "urgent"] },
                    "type": { "type": "string", "enum": ["task", "bug", "feature", "improvement"] },
                    "due": { "type": "string", "description": "YYYY-MM-DD" },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "module": { "type": "string" },
                    "parent": { "type": "string", "description": "Task id of the same project this is a sub-item of" },
                    "blocked_by": { "type": "array", "items": { "type": "string" }, "description": "Task ids of the same project that block it" },
                    "evidence": { "type": "array", "items": { "type": "string" }, "description": "Links or file paths that show the work was done, like a pull request URL" },
                    "top": { "type": "boolean", "description": "Put it at the top of the lane" }
                },
                "required": ["project", "title"]
            })
        },
    },
    Tool {
        name: "update_task",
        description: "Change a work item. Only the fields given change. due, module, or parent set to an empty string clears them. labels replaces all labels; add_labels and remove_labels change some. blocked_by replaces all blockers; add_blocked_by and remove_blocked_by change some, and add_blocks and remove_blocks change which items wait on this one. add_evidence and remove_evidence take links or file paths that show the work was done. append_notes adds a paragraph to the notes.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "Task id, like WEB-12" },
                    "title": { "type": "string" },
                    "notes": { "type": "string" },
                    "append_notes": { "type": "string" },
                    "status": { "type": "string", "description": "Lane name or status: backlog, todo, doing, done" },
                    "priority": { "type": "string", "enum": ["none", "low", "medium", "high", "urgent"] },
                    "type": { "type": "string", "enum": ["task", "bug", "feature", "improvement"] },
                    "due": { "type": "string", "description": "YYYY-MM-DD, or empty to clear" },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "add_labels": { "type": "array", "items": { "type": "string" } },
                    "remove_labels": { "type": "array", "items": { "type": "string" } },
                    "module": { "type": "string", "description": "Module name, or empty to clear" },
                    "parent": { "type": "string", "description": "Task id of the same project, or empty to clear" },
                    "blocked_by": { "type": "array", "items": { "type": "string" } },
                    "add_blocked_by": { "type": "array", "items": { "type": "string" } },
                    "remove_blocked_by": { "type": "array", "items": { "type": "string" } },
                    "add_blocks": { "type": "array", "items": { "type": "string" } },
                    "remove_blocks": { "type": "array", "items": { "type": "string" } },
                    "add_evidence": { "type": "array", "items": { "type": "string" }, "description": "Links or file paths, like a pull request URL" },
                    "remove_evidence": { "type": "array", "items": { "type": "string" }, "description": "Exactly as shown on the task" }
                },
                "required": ["id"]
            })
        },
    },
    Tool {
        name: "archive_task",
        description: "Archive a work item: it leaves the board, lists, and search but is kept, with its history, until restored. Use this instead of deleting duplicates or dropped work.",
        schema: || json!({ "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }),
    },
    Tool {
        name: "restore_task",
        description: "Bring an archived work item back to the board, in the lane it left.",
        schema: || json!({ "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }),
    },
];

/// Runs one tool. `delete_task` is here too, for the command; MCP clients don't see it.
pub fn call(store: &Arc<ProjectStore>, tool: &str, args: &Value) -> Result<Value, CoreError> {
    let args = Args(args.as_object().cloned().unwrap_or_default());
    match tool {
        "list_projects" => list_projects(store),
        "list_tasks" => list_tasks(store, &args),
        "get_task" => get_task(store, &args),
        "search_tasks" => search_tasks(store, &args),
        "create_task" => create_task(store, &args),
        "update_task" => update_task(store, &args),
        "archive_task" => archive_task(store, &args),
        "restore_task" => restore_task(store, &args),
        "delete_task" => delete_task(store, &args),
        other => Err(CoreError::invalid(format!("Unknown tool '{other}'."))),
    }
}

struct Args(Map<String, Value>);

impl Args {
    fn text(&self, key: &str) -> Option<String> {
        match self.0.get(key)? {
            Value::String(text) => Some(text.clone()),
            Value::Null => Some(String::new()),
            other => Some(other.to_string()),
        }
    }

    fn required(&self, key: &str) -> Result<String, CoreError> {
        self.text(key)
            .filter(|text| !text.trim().is_empty())
            .ok_or_else(|| CoreError::invalid(format!("'{key}' is required.")))
    }

    fn flag(&self, key: &str) -> bool {
        self.0.get(key).and_then(Value::as_bool).unwrap_or(false)
    }

    /// Like `list`, but a single string is one item: links and paths may hold commas.
    fn lines(&self, key: &str) -> Option<Vec<String>> {
        match self.0.get(key)? {
            Value::String(text) => Some(vec![text.clone()]),
            _ => self.list(key),
        }
    }

    fn list(&self, key: &str) -> Option<Vec<String>> {
        match self.0.get(key)? {
            Value::Array(items) => Some(items.iter().filter_map(|item| item.as_str().map(str::to_string)).collect()),
            Value::String(text) => {
                Some(text.split(',').map(|part| part.trim().to_string()).filter(|p| !p.is_empty()).collect())
            }
            _ => None,
        }
    }
}

/// A project with what's needed to read its tasks.
struct Context {
    project: Project,
    lanes: Vec<Lane>,
    labels: Vec<TaskLabel>,
    modules: Vec<Module>,
    /// Every task, archived ones too, in number order: links name any of them.
    tasks: Vec<TaskItem>,
}

impl Context {
    fn load(store: &ProjectStore, project: Project) -> Result<Self, CoreError> {
        let mut tasks = store.tasks(project.id.clone())?;
        tasks.extend(store.archived_tasks(project.id.clone())?);
        tasks.sort_by_key(|task| task.number);
        Ok(Context {
            lanes: store.lanes(project.id.clone())?,
            labels: store.labels(project.id.clone())?,
            modules: store.modules(project.id.clone())?,
            tasks,
            project,
        })
    }

    fn code(&self, task: &TaskItem) -> String {
        format!("{}-{}", self.project.key, task.number)
    }

    /// The ids of the tasks that pass `wanted`, in number order.
    fn codes(&self, wanted: impl Fn(&TaskItem) -> bool) -> Vec<String> {
        self.tasks.iter().filter(|task| wanted(task)).map(|task| self.code(task)).collect()
    }

    /// The internal id of a task of this project, named like `WEB-12`.
    fn task_id(&self, name: &str) -> Result<String, CoreError> {
        let (key, number) = split_id(name)?;
        if !key.eq_ignore_ascii_case(&self.project.key) && !key.eq_ignore_ascii_case(&self.project.name) {
            return Err(CoreError::invalid(format!(
                "{} can't be linked: a work item only links to items in its own project ({}).",
                name.trim(),
                self.project.key
            )));
        }
        self.tasks
            .iter()
            .find(|task| task.number == number)
            .map(|task| task.id.clone())
            .ok_or_else(|| CoreError::invalid(format!("No task {}.", name.trim())))
    }

    fn task_ids(&self, names: &[String]) -> Result<Vec<String>, CoreError> {
        names.iter().map(|name| self.task_id(name)).collect()
    }

    fn task_json(&self, task: &TaskItem, full: bool) -> Value {
        let lane = self.lanes.iter().find(|lane| lane.id == task.lane_id);
        let mut value = json!({
            "id": self.code(task),
            "title": task.title,
            "status": lane.map(|lane| lane.status.as_str()).unwrap_or(task.status.as_str()),
            "lane": lane.map(|lane| lane.name.as_str()).unwrap_or(""),
            "type": task.kind.as_str(),
            "priority": task.priority.as_str(),
            "due": task.due_date,
            "labels": task.label_ids.iter()
                .filter_map(|id| self.labels.iter().find(|label| &label.id == id).map(|label| label.name.clone()))
                .collect::<Vec<_>>(),
            "module": task.module_id.as_ref()
                .and_then(|id| self.modules.iter().find(|module| &module.id == id).map(|module| module.name.clone())),
        });
        if task.archived_at.is_some() {
            value["archived"] = json!(true);
        }
        // Links are left out when there are none.
        if let Some(parent) = &task.parent_id {
            value["parent"] = json!(self.codes(|other| &other.id == parent).pop());
        }
        for (key, codes) in [
            ("children", self.codes(|other| other.parent_id.as_ref() == Some(&task.id))),
            ("blocked_by", self.codes(|other| task.blocker_ids.contains(&other.id))),
            ("blocks", self.codes(|other| other.blocker_ids.contains(&task.id))),
        ] {
            if !codes.is_empty() {
                value[key] = json!(codes);
            }
        }
        if task.blocked {
            value["blocked"] = json!(true);
        }
        if !task.evidence.is_empty() {
            value["evidence"] = json!(task.evidence);
        }
        if full {
            value["project"] = json!(self.project.name);
            value["notes"] = json!(task.notes);
            value["created_at"] = json!(task.created_at);
            value["completed_at"] = json!(task.completed_at);
        } else if !task.notes.is_empty() {
            value["has_notes"] = json!(true);
        }
        value
    }

    /// A lane by name ("In Progress") or status word ("doing", "to do", "done").
    fn lane(&self, wanted: &str) -> Result<&Lane, CoreError> {
        let wanted = wanted.trim().to_lowercase();
        if let Some(lane) = self.lanes.iter().find(|lane| lane.name.to_lowercase() == wanted) {
            return Ok(lane);
        }
        let status = match wanted.replace(['-', '_'], " ").as_str() {
            "backlog" => Some(TaskStatus::Backlog),
            "todo" | "to do" => Some(TaskStatus::Todo),
            "doing" | "in progress" | "started" => Some(TaskStatus::Doing),
            "done" | "complete" | "completed" | "closed" => Some(TaskStatus::Done),
            _ => None,
        };
        status.and_then(|status| self.lanes.iter().find(|lane| lane.status == status)).ok_or_else(|| {
            let names: Vec<&str> = self.lanes.iter().map(|lane| lane.name.as_str()).collect();
            CoreError::invalid(format!("No lane '{wanted}' in {}. Lanes: {}.", self.project.key, names.join(", ")))
        })
    }

    /// For filtering: the lane with this name, or every lane with this status ("doing" is In Progress
    /// and Review).
    fn lanes_matching(&self, wanted: &str) -> Result<Vec<String>, CoreError> {
        let lane = self.lane(wanted)?;
        if lane.name.eq_ignore_ascii_case(wanted.trim()) {
            return Ok(vec![lane.id.clone()]);
        }
        Ok(self.lanes.iter().filter(|other| other.status == lane.status).map(|other| other.id.clone()).collect())
    }

    fn label_ids(&self, names: &[String]) -> Result<Vec<String>, CoreError> {
        names
            .iter()
            .map(|name| {
                self.labels
                    .iter()
                    .find(|label| label.name.eq_ignore_ascii_case(name.trim()))
                    .map(|label| label.id.clone())
                    .ok_or_else(|| {
                        let known: Vec<&str> = self.labels.iter().map(|label| label.name.as_str()).collect();
                        CoreError::invalid(format!(
                            "No label '{name}' in {}. Labels: {}.",
                            self.project.key,
                            if known.is_empty() { "none yet".to_string() } else { known.join(", ") }
                        ))
                    })
            })
            .collect()
    }

    fn module_id(&self, name: &str) -> Result<Option<String>, CoreError> {
        if name.trim().is_empty() {
            return Ok(None);
        }
        self.modules
            .iter()
            .find(|module| module.name.eq_ignore_ascii_case(name.trim()))
            .map(|module| Some(module.id.clone()))
            .ok_or_else(|| {
                let known: Vec<&str> = self.modules.iter().map(|module| module.name.as_str()).collect();
                CoreError::invalid(format!(
                    "No module '{name}' in {}. Modules: {}.",
                    self.project.key,
                    if known.is_empty() { "none yet".to_string() } else { known.join(", ") }
                ))
            })
    }
}

fn project_by_key(store: &ProjectStore, key: &str) -> Result<Project, CoreError> {
    let projects = store.projects(true)?;
    projects
        .iter()
        .find(|project| project.key.eq_ignore_ascii_case(key.trim()))
        .or_else(|| projects.iter().find(|project| project.name.eq_ignore_ascii_case(key.trim())))
        .cloned()
        .ok_or_else(|| {
            let keys: Vec<String> =
                projects.iter().filter(|p| !p.archived).map(|p| format!("{} ({})", p.key, p.name)).collect();
            let known = if keys.is_empty() { "none yet; create one in the app".to_string() } else { keys.join(", ") };
            CoreError::invalid(format!("No project '{key}'. Projects: {known}."))
        })
}

/// `WEB-12` → the key and the number.
fn split_id(id: &str) -> Result<(&str, i64), CoreError> {
    let id = id.trim();
    id.rsplit_once('-')
        .and_then(|(key, number)| number.parse::<i64>().ok().map(|number| (key, number)))
        .ok_or_else(|| CoreError::invalid(format!("'{id}' is not a task id. Ids look like WEB-12.")))
}

/// `WEB-12` → the project's context and the task.
fn find_task(store: &ProjectStore, id: &str) -> Result<(Context, TaskItem), CoreError> {
    let id = id.trim();
    let (key, number) = split_id(id)?;
    let context = Context::load(store, project_by_key(store, key)?)?;
    let task = context
        .tasks
        .iter()
        .find(|task| task.number == number)
        .cloned()
        .ok_or_else(|| CoreError::invalid(format!("No task {id}.")))?;
    Ok((context, task))
}

/// One task in full, read after a change so its links and their ids are current.
fn changed_task(store: &ProjectStore, project: Project, task_id: &str) -> Result<Value, CoreError> {
    let context = Context::load(store, project)?;
    let task =
        context.tasks.iter().find(|task| task.id == task_id).ok_or_else(|| CoreError::invalid("The task is gone."))?;
    Ok(context.task_json(task, true))
}

fn parse_priority(text: &str) -> Result<Priority, CoreError> {
    let text = text.trim().to_lowercase();
    let text = if text == "no priority" || text.is_empty() { "none".to_string() } else { text };
    Priority::parse(&text)
        .ok_or_else(|| CoreError::invalid(format!("Priority '{text}' is not one of none, low, medium, high, urgent.")))
}

fn parse_kind(text: &str) -> Result<TaskKind, CoreError> {
    let text = text.trim().to_lowercase();
    TaskKind::parse(&text)
        .ok_or_else(|| CoreError::invalid(format!("Type '{text}' is not one of task, bug, feature, improvement.")))
}

fn list_projects(store: &ProjectStore) -> Result<Value, CoreError> {
    let mut projects = Vec::new();
    for project in store.projects(false)? {
        let context = Context::load(store, project)?;
        let tasks = store.tasks(context.project.id.clone())?;
        let open = tasks.iter().filter(|task| task.status != TaskStatus::Done).count();
        projects.push(json!({
            "key": context.project.key,
            "name": context.project.name,
            "open_tasks": open,
            "done_tasks": tasks.len() - open,
            "lanes": context.lanes.iter().map(|lane| json!({ "name": lane.name, "status": lane.status.as_str() })).collect::<Vec<_>>(),
            "labels": context.labels.iter().map(|label| label.name.clone()).collect::<Vec<_>>(),
            "modules": context.modules.iter().map(|module| module.name.clone()).collect::<Vec<_>>(),
        }));
    }
    Ok(json!(projects))
}

fn list_tasks(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let context = Context::load(store, project_by_key(store, &args.required("project")?)?)?;
    let lanes = args.text("status").filter(|s| !s.is_empty()).map(|s| context.lanes_matching(&s)).transpose()?;
    // The command sends `labels` (from --label); MCP sends `label`.
    let label_names = args.text("label").filter(|s| !s.is_empty()).map(|s| vec![s]).or_else(|| args.list("labels"));
    let label = label_names.filter(|names| !names.is_empty()).map(|names| context.label_ids(&names)).transpose()?;
    let module = args.text("module").filter(|s| !s.is_empty()).map(|s| context.module_id(&s)).transpose()?.flatten();
    let parent = args.text("parent").filter(|s| !s.is_empty()).map(|s| context.task_id(&s)).transpose()?;
    let blocked = args.0.get("blocked").and_then(Value::as_bool);
    let no_evidence = args.flag("no_evidence");
    let include_done = args.flag("include_done")
        || lanes.as_ref().is_some_and(|ids| {
            context.lanes.iter().any(|lane| ids.contains(&lane.id) && lane.status == TaskStatus::Done)
        });
    if args.flag("archived") {
        let archived = store.archived_tasks(context.project.id.clone())?;
        return Ok(json!(archived.iter().map(|task| context.task_json(task, false)).collect::<Vec<_>>()));
    }
    // Board order: lane by lane, then each lane's order.
    let mut tasks = store.tasks(context.project.id.clone())?;
    tasks.sort_by_key(|task| {
        (context.lanes.iter().position(|lane| lane.id == task.lane_id).unwrap_or(usize::MAX), task.sort_order)
    });
    let listed: Vec<Value> = tasks
        .iter()
        .filter(|task| include_done || task.status != TaskStatus::Done)
        .filter(|task| lanes.as_ref().is_none_or(|ids| ids.contains(&task.lane_id)))
        .filter(|task| label.as_ref().is_none_or(|ids| ids.iter().all(|id| task.label_ids.contains(id))))
        .filter(|task| module.as_ref().is_none_or(|id| task.module_id.as_ref() == Some(id)))
        .filter(|task| parent.as_ref().is_none_or(|id| task.parent_id.as_ref() == Some(id)))
        .filter(|task| blocked.is_none_or(|wanted| task.blocked == wanted))
        .filter(|task| !no_evidence || task.evidence.is_empty())
        .map(|task| context.task_json(task, false))
        .collect();
    Ok(json!(listed))
}

fn get_task(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let (context, task) = find_task(store, &args.required("id")?)?;
    let mut value = context.task_json(&task, true);
    value["history"] = json!(
        store
            .task_history(task.id.clone())?
            .into_iter()
            .map(|change| json!({ "at": change.at, "field": change.field, "from": change.old_value, "to": change.new_value }))
            .collect::<Vec<_>>()
    );
    Ok(value)
}

fn search_tasks(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let limit = args.0.get("limit").and_then(Value::as_u64).unwrap_or(20).min(100) as u32;
    let found = store.search(args.required("query")?, limit)?;
    let projects = store.projects(false)?;
    let mut contexts: Vec<Context> = Vec::new();
    let mut results = Vec::new();
    for task in found.tasks {
        if !contexts.iter().any(|context| context.project.id == task.project_id) {
            let Some(project) = projects.iter().find(|project| project.id == task.project_id) else { continue };
            contexts.push(Context::load(store, project.clone())?);
        }
        if let Some(context) = contexts.iter().find(|context| context.project.id == task.project_id) {
            results.push(context.task_json(&task, false));
        }
    }
    Ok(json!(results))
}

fn create_task(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let context = Context::load(store, project_by_key(store, &args.required("project")?)?)?;
    let lane = match args.text("status").filter(|s| !s.is_empty()) {
        Some(status) => context.lane(&status)?.clone(),
        None => context.lane("todo").or_else(|_| context.lane("backlog"))?.clone(),
    };
    // Check everything before creating, so a bad label leaves no half-made task behind.
    let labels = args.list("labels").map(|names| context.label_ids(&names)).transpose()?;
    let module = args.text("module").map(|name| context.module_id(&name)).transpose()?.flatten();
    let priority = args.text("priority").map(|p| parse_priority(&p)).transpose()?;
    let kind = args.text("type").map(|k| parse_kind(&k)).transpose()?;
    let due = args.text("due").filter(|d| !d.trim().is_empty());
    if let Some(due) = &due {
        validate_date(due)?;
    }
    let mut proof: Vec<String> = Vec::new();
    for target in args.lines("evidence").unwrap_or_default() {
        let target = evidence::clean(&target)?;
        if proof.contains(&target) {
            return Err(CoreError::invalid(format!("The evidence '{target}' is listed twice.")));
        }
        proof.push(target);
    }
    // A new task blocks nothing and has no sub-items, so these can't be refused once found.
    let links = Relations {
        add_evidence: proof,
        parent: args.text("parent").filter(|s| !s.is_empty()).map(|s| context.task_id(&s)).transpose()?.map(Some),
        blocked_by: args.list("blocked_by").map(|names| context.task_ids(&names)).transpose()?,
        ..Relations::default()
    };

    let created = store.create_task(lane.id.clone(), args.required("title")?, args.flag("top"))?;
    let task = TaskItem {
        notes: args.text("notes").unwrap_or_default(),
        priority: priority.unwrap_or(created.priority),
        kind: kind.unwrap_or(created.kind),
        due_date: due,
        module_id: module,
        ..created.clone()
    };
    let mut task = if task != created { store.update_task(task)? } else { task };
    if let Some(labels) = labels.filter(|labels| !labels.is_empty()) {
        task = store.set_task_labels(task.id.clone(), labels)?;
    }
    store.relate(&task.id, &links)?;
    changed_task(store, context.project, &task.id)
}

fn update_task(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let (context, saved) = find_task(store, &args.required("id")?)?;
    let mut task = saved.clone();
    if let Some(title) = args.text("title") {
        task.title = title;
    }
    if let Some(notes) = args.text("notes") {
        task.notes = notes;
    }
    if let Some(more) = args.text("append_notes").filter(|text| !text.trim().is_empty()) {
        task.notes = if task.notes.trim().is_empty() { more } else { format!("{}\n\n{}", task.notes.trim_end(), more) };
    }
    if let Some(priority) = args.text("priority") {
        task.priority = parse_priority(&priority)?;
    }
    if let Some(kind) = args.text("type") {
        task.kind = parse_kind(&kind)?;
    }
    if let Some(due) = args.text("due") {
        task.due_date = if due.trim().is_empty() { None } else { Some(due.trim().to_string()) };
    }
    if let Some(module) = args.text("module") {
        task.module_id = context.module_id(&module)?;
    }
    let mut labels = task.label_ids.clone();
    if let Some(names) = args.list("labels") {
        labels = context.label_ids(&names)?;
    }
    for id in args.list("add_labels").map(|names| context.label_ids(&names)).transpose()?.unwrap_or_default() {
        if !labels.contains(&id) {
            labels.push(id);
        }
    }
    let removed = args.list("remove_labels").map(|names| context.label_ids(&names)).transpose()?.unwrap_or_default();
    labels.retain(|id| !removed.contains(id));
    let lane =
        args.text("status").filter(|s| !s.is_empty()).map(|status| context.lane(&status).cloned()).transpose()?;

    let ids = |key: &str| args.list(key).map(|names| context.task_ids(&names)).transpose();
    let parent = args
        .text("parent")
        .map(|name| if name.trim().is_empty() { Ok(None) } else { context.task_id(&name).map(Some) })
        .transpose()?;
    let (replaced, added, removed) = (ids("blocked_by")?, ids("add_blocked_by")?, ids("remove_blocked_by")?);
    let blocked_by = (replaced.is_some() || added.is_some() || removed.is_some()).then(|| {
        let mut blockers = replaced.unwrap_or_else(|| saved.blocker_ids.clone());
        blockers.extend(added.unwrap_or_default());
        let removed = removed.unwrap_or_default();
        blockers.retain(|id| !removed.contains(id));
        blockers
    });
    let links = Relations {
        parent,
        blocked_by,
        add_blocks: ids("add_blocks")?.unwrap_or_default(),
        remove_blocks: ids("remove_blocks")?.unwrap_or_default(),
        add_evidence: args.lines("add_evidence").unwrap_or_default(),
        remove_evidence: args.lines("remove_evidence").unwrap_or_default(),
    };

    // Links and evidence go first: they are what can still be refused, and then nothing else may be saved. So check
    // the rest of what the store would refuse before them.
    required_text(&task.title, "Task title")?;
    if let Some(due) = &task.due_date {
        validate_date(due)?;
    }
    store.relate(&saved.id, &links)?;
    if task != saved {
        task = store.update_task(task)?;
    }
    let mut sorted_old = saved.label_ids.clone();
    sorted_old.sort();
    let mut sorted_new = labels.clone();
    sorted_new.sort();
    if sorted_old != sorted_new {
        task = store.set_task_labels(task.id.clone(), labels)?;
    }
    if let Some(lane) = lane.filter(|lane| lane.id != task.lane_id) {
        task = store.move_task(task.id.clone(), lane.id, 0)?;
    }
    changed_task(store, context.project, &task.id)
}

fn archive_task(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let (context, task) = find_task(store, &args.required("id")?)?;
    let task = store.archive_task(task.id)?;
    changed_task(store, context.project, &task.id)
}

fn restore_task(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let (context, task) = find_task(store, &args.required("id")?)?;
    let task = store.restore_task(task.id)?;
    changed_task(store, context.project, &task.id)
}

fn delete_task(store: &ProjectStore, args: &Args) -> Result<Value, CoreError> {
    let (context, task) = find_task(store, &args.required("id")?)?;
    let id = format!("{}-{}", context.project.key, task.number);
    store.delete_task(task.id)?;
    Ok(json!({ "deleted": id }))
}

// MARK: MCP

/// What the MCP server says it is. A release build sets OPENBOARD_VERSION from its tag.
const VERSION: &str = match option_env!("OPENBOARD_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};

/// Answers one MCP (JSON-RPC 2.0) message. Notifications get no answer.
pub fn handle_mcp(store: &Arc<ProjectStore>, message: &Value) -> Option<Value> {
    let id = message.get("id").cloned();
    let method = message.get("method").and_then(Value::as_str).unwrap_or("");
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": params.get("protocolVersion").and_then(Value::as_str).unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "openboard", "version": VERSION },
            "instructions": guide(),
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({
            "tools": TOOLS.iter().map(|tool| json!({
                "name": tool.name,
                "description": tool.description,
                "inputSchema": (tool.schema)(),
            })).collect::<Vec<_>>()
        })),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            // Tool errors are answers the agent can read and fix, not protocol errors.
            let (text, is_error) = if TOOLS.iter().any(|tool| tool.name == name) {
                match call(store, name, &args) {
                    Ok(value) => (serde_json::to_string_pretty(&value).unwrap_or_default(), false),
                    Err(error) => (error.to_string(), true),
                }
            } else {
                (format!("Unknown tool '{name}'."), true)
            };
            Ok(json!({ "content": [{ "type": "text", "text": text }], "isError": is_error }))
        }
        _ if id.is_none() => return None,
        _ => Err(json!({ "code": -32601, "message": format!("Method not found: {method}") })),
    };
    let id = id?;
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
    })
}

// MARK: Command line

/// What a command line asks for.
#[derive(Debug, PartialEq)]
pub enum Command {
    Help,
    Mcp,
    Tool(&'static str, Value),
    /// Delete needs `--yes`; without it the command explains instead.
    Refused(String),
}

/// Turns `openboard edit WEB-12 --title X --add-label Bug` into a tool and its arguments. `--store`
/// is taken out before this.
pub fn parse_command(args: &[String]) -> Result<Command, CoreError> {
    let Some((command, rest)) = args.split_first() else { return Ok(Command::Help) };
    let mut positional = Vec::new();
    let mut options = Map::new();
    let mut index = 0;
    while index < rest.len() {
        let arg = &rest[index];
        if let Some(name) = arg.strip_prefix("--") {
            let key = name.replace('-', "_");
            match key.as_str() {
                "all" | "top" | "yes" | "archived" | "blocked" | "no_evidence" => {
                    options.insert(key, json!(true));
                }
                "unblocked" => {
                    options.insert("blocked".into(), json!(false));
                }
                "no_parent" => {
                    options.insert("parent".into(), json!(""));
                }
                "no_due" => {
                    options.insert("due".into(), json!(""));
                }
                "no_module" => {
                    options.insert("module".into(), json!(""));
                }
                _ => {
                    let value =
                        rest.get(index + 1).ok_or_else(|| CoreError::invalid(format!("--{name} needs a value.")))?;
                    index += 1;
                    let key = match key.as_str() {
                        "label" => "labels".to_string(),
                        "add_label" => "add_labels".to_string(),
                        "remove_label" => "remove_labels".to_string(),
                        _ => key,
                    };
                    let links = matches!(
                        key.as_str(),
                        "blocked_by" | "add_blocked_by" | "remove_blocked_by" | "add_blocks" | "remove_blocks"
                    );
                    // One link or path per option, never split: both may hold commas.
                    if key.ends_with("evidence") {
                        let list = options.entry(key).or_insert_with(|| json!([]));
                        if let Some(items) = list.as_array_mut() {
                            items.push(json!(value));
                        }
                    } else if links || key.ends_with("labels") {
                        let list = options.entry(key).or_insert_with(|| json!([]));
                        if let Some(items) = list.as_array_mut() {
                            // `--blocked-by ""` means none.
                            items.extend(
                                value
                                    .split(',')
                                    .map(str::trim)
                                    .filter(|part| !links || !part.is_empty())
                                    .map(|part| json!(part)),
                            );
                        }
                    } else if key == "limit" {
                        options.insert(
                            key,
                            json!(value.parse::<u64>().map_err(|_| CoreError::invalid("--limit takes a number."))?),
                        );
                    } else {
                        options.insert(key, json!(value));
                    }
                }
            }
        } else {
            positional.push(arg.clone());
        }
        index += 1;
    }
    let need = |count: usize, usage: &str| -> Result<(), CoreError> {
        if positional.len() < count { Err(CoreError::invalid(format!("Usage: openboard {usage}"))) } else { Ok(()) }
    };
    let tool = match command.as_str() {
        "help" | "--help" | "-h" => return Ok(Command::Help),
        "mcp" => return Ok(Command::Mcp),
        "projects" => "list_projects",
        "tasks" => {
            need(1, "tasks <PROJECT> [--status S] [--label L] [--module M] [--all]")?;
            options.insert("project".into(), json!(positional[0]));
            if options.remove("all").is_some() {
                options.insert("include_done".into(), json!(true));
            }
            "list_tasks"
        }
        "show" | "history" => {
            need(1, "show <ID>")?;
            options.insert("id".into(), json!(positional[0]));
            "get_task"
        }
        "search" => {
            need(1, "search <WORDS> [--limit N]")?;
            options.insert("query".into(), json!(positional.join(" ")));
            "search_tasks"
        }
        "add" => {
            need(
                2,
                "add <PROJECT> <TITLE> [--notes …] [--status …] [--priority …] [--type …] [--due …] [--label …] [--module …]",
            )?;
            options.insert("project".into(), json!(positional[0]));
            options.insert("title".into(), json!(positional[1..].join(" ")));
            "create_task"
        }
        "edit" => {
            need(1, "edit <ID> [--title …] [--notes …] [--append-notes …] [--status …] [--priority …] [--label …] …")?;
            options.insert("id".into(), json!(positional[0]));
            "update_task"
        }
        "move" => {
            need(2, "move <ID> <LANE OR STATUS>")?;
            options.insert("id".into(), json!(positional[0]));
            options.insert("status".into(), json!(positional[1..].join(" ")));
            "update_task"
        }
        "done" => {
            need(1, "done <ID>")?;
            options.insert("id".into(), json!(positional[0]));
            options.insert("status".into(), json!("done"));
            "update_task"
        }
        "archive" | "restore" => {
            need(1, &format!("{command} <ID>"))?;
            options.insert("id".into(), json!(positional[0]));
            if command == "archive" { "archive_task" } else { "restore_task" }
        }
        "delete" => {
            need(1, "delete <ID> --yes")?;
            if options.remove("yes").is_none() {
                return Ok(Command::Refused(format!(
                    "Deleting {} can't be undone. Run `openboard delete {} --yes` to confirm.",
                    positional[0], positional[0]
                )));
            }
            options.insert("id".into(), json!(positional[0]));
            "delete_task"
        }
        other => return Err(CoreError::invalid(format!("Unknown command '{other}'. Run `openboard help`."))),
    };
    Ok(Command::Tool(tool, Value::Object(options)))
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_built_in_guide_stops_before_the_notes_for_code_changes() {
        let guide = super::guide();
        assert!(guide.starts_with("# Working with OpenBoard tasks"));
        assert!(guide.contains("## Where the data is"));
        assert!(!guide.contains("Working on OpenBoard's code"));
        assert!(!guide.contains("<!--"));
    }

    use super::*;
    use crate::store::IN_MEMORY;

    fn store() -> Arc<ProjectStore> {
        let store = ProjectStore::open(IN_MEMORY.into()).unwrap();
        let project = store.create_project("Website".into()).unwrap();
        let project = store.update_project(Project { key: "WEB".into(), ..project }).unwrap();
        store.create_label(project.id.clone(), "Bug".into(), "red".into()).unwrap();
        store.create_label(project.id.clone(), "Design".into(), "pink".into()).unwrap();
        store.create_module(project.id.clone(), "Launch".into(), String::new()).unwrap();
        store
    }

    fn run(store: &Arc<ProjectStore>, tool: &str, args: Value) -> Result<Value, CoreError> {
        call(store, tool, &args)
    }

    #[test]
    fn agents_create_edit_and_move_tasks_by_names() {
        let store = store();
        let created = run(
            &store,
            "create_task",
            json!({
                "project": "web", "title": "Fix the header", "priority": "high", "type": "bug",
                "labels": ["bug"], "module": "launch", "due": "2026-12-01", "notes": "Repro on Safari."
            }),
        )
        .unwrap();
        assert_eq!(created["id"], "WEB-1");
        assert_eq!((created["status"].as_str(), created["lane"].as_str()), (Some("todo"), Some("To Do")));
        assert_eq!((created["priority"].as_str(), created["type"].as_str()), (Some("high"), Some("bug")));
        assert_eq!(created["labels"], json!(["Bug"]));
        assert_eq!(created["module"], "Launch");

        let updated = run(
            &store,
            "update_task",
            json!({
                "id": "web-1", "title": "Fix the sticky header", "append_notes": "Also on Chrome.",
                "add_labels": ["Design"], "remove_labels": ["Bug"], "status": "In Progress", "due": ""
            }),
        )
        .unwrap();
        assert_eq!(updated["title"], "Fix the sticky header");
        assert_eq!(updated["notes"], "Repro on Safari.\n\nAlso on Chrome.");
        assert_eq!(updated["labels"], json!(["Design"]));
        assert_eq!(updated["status"], "doing");
        assert_eq!(updated["due"], Value::Null);

        let task = run(&store, "get_task", json!({ "id": "WEB-1" })).unwrap();
        let fields: Vec<&str> =
            task["history"].as_array().unwrap().iter().filter_map(|c| c["field"].as_str()).collect();
        for field in ["created", "title", "notes", "labels", "status", "due date", "priority", "type", "module"] {
            assert!(fields.contains(&field), "history has no {field}: {fields:?}");
        }

        let web = store.projects(false).unwrap().remove(0);
        store.create_lane(web.id.clone(), "Review".into(), TaskStatus::Doing).unwrap();
        run(
            &store,
            "create_task",
            json!({ "project": "WEB", "title": "In review", "status": "Review", "labels": "Bug" }),
        )
        .unwrap();
        let doing = run(&store, "list_tasks", json!({ "project": "WEB", "status": "doing" })).unwrap();
        assert_eq!(doing.as_array().unwrap().len(), 2, "doing covers In Progress and Review: {doing}");
        assert_eq!(
            run(&store, "list_tasks", json!({ "project": "WEB", "status": "review" }))
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            run(&store, "list_tasks", json!({ "project": "WEB", "labels": ["Bug"] })).unwrap()[0]["id"],
            "WEB-2"
        );
        assert!(run(&store, "list_tasks", json!({ "project": "WEB", "label": "Nope" })).is_err());
        run(&store, "delete_task", json!({ "id": "WEB-2" })).unwrap();

        run(&store, "update_task", json!({ "id": "WEB-1", "status": "done" })).unwrap();
        assert_eq!(run(&store, "list_tasks", json!({ "project": "WEB" })).unwrap(), json!([]));
        assert_eq!(
            run(&store, "list_tasks", json!({ "project": "WEB", "include_done": true }))
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            run(&store, "list_tasks", json!({ "project": "WEB", "status": "done" })).unwrap().as_array().unwrap().len(),
            1
        );
        assert_eq!(run(&store, "search_tasks", json!({ "query": "sticky" })).unwrap()[0]["id"], "WEB-1");
        assert_eq!(run(&store, "list_projects", json!({})).unwrap()[0]["done_tasks"], 1);
    }

    #[test]
    fn bad_names_explain_what_exists_and_change_nothing() {
        let store = store();
        let error =
            run(&store, "create_task", json!({ "project": "WEB", "title": "X", "labels": ["Nope"] })).unwrap_err();
        assert!(error.to_string().contains("Labels: Bug, Design"), "{error}");
        assert!(
            run(&store, "list_tasks", json!({ "project": "WEB", "include_done": true }))
                .unwrap()
                .as_array()
                .unwrap()
                .is_empty()
        );

        assert!(
            run(&store, "create_task", json!({ "project": "NOPE", "title": "X" }))
                .unwrap_err()
                .to_string()
                .contains("WEB (Website)")
        );
        assert!(run(&store, "get_task", json!({ "id": "WEB" })).unwrap_err().to_string().contains("look like WEB-12"));
        assert!(run(&store, "update_task", json!({ "id": "WEB-9" })).is_err());
        assert!(
            run(&store, "create_task", json!({ "project": "WEB", "title": "X", "status": "later" }))
                .unwrap_err()
                .to_string()
                .contains("Lanes:")
        );
        assert!(run(&store, "create_task", json!({ "project": "WEB", "title": "X", "priority": "huge" })).is_err());
        assert!(run(&store, "create_task", json!({ "project": "WEB", "title": "X", "due": "2026-13-01" })).is_err());
        assert!(run(&store, "create_task", json!({ "project": "WEB", "title": "  " })).is_err());
        assert!(
            run(&store, "list_tasks", json!({ "project": "WEB", "include_done": true }))
                .unwrap()
                .as_array()
                .unwrap()
                .is_empty()
        );

        run(&store, "create_task", json!({ "project": "WEB", "title": "Keep" })).unwrap();
        // Archive hides it, get_task still finds it, restore brings it back.
        assert_eq!(run(&store, "archive_task", json!({ "id": "WEB-1" })).unwrap()["archived"], true);
        assert!(run(&store, "list_tasks", json!({ "project": "WEB" })).unwrap().as_array().unwrap().is_empty());
        assert_eq!(run(&store, "list_tasks", json!({ "project": "WEB", "archived": true })).unwrap()[0]["id"], "WEB-1");
        assert_eq!(run(&store, "get_task", json!({ "id": "WEB-1" })).unwrap()["archived"], true);
        assert!(run(&store, "restore_task", json!({ "id": "WEB-1" })).unwrap().get("archived").is_none());
        assert_eq!(run(&store, "list_tasks", json!({ "project": "WEB" })).unwrap().as_array().unwrap().len(), 1);
        assert_eq!(run(&store, "delete_task", json!({ "id": "WEB-1" })).unwrap()["deleted"], "WEB-1");
        assert!(!TOOLS.iter().any(|tool| tool.name == "delete_task"));
    }

    fn ids(list: &Value) -> Vec<&str> {
        list.as_array().unwrap().iter().filter_map(|task| task["id"].as_str()).collect()
    }

    #[test]
    fn agents_link_work_items_by_id() {
        let store = store();
        for title in ["Epic", "Design"] {
            run(&store, "create_task", json!({ "project": "WEB", "title": title })).unwrap();
        }
        let build = run(
            &store,
            "create_task",
            json!({ "project": "WEB", "title": "Build", "parent": "web-1", "blocked_by": ["WEB-2"] }),
        )
        .unwrap();
        assert_eq!(build["parent"], "WEB-1");
        assert_eq!(build["blocked_by"], json!(["WEB-2"]));
        assert_eq!(build["blocked"], true);
        assert_eq!(run(&store, "get_task", json!({ "id": "WEB-1" })).unwrap()["children"], json!(["WEB-3"]));
        assert_eq!(run(&store, "get_task", json!({ "id": "WEB-2" })).unwrap()["blocks"], json!(["WEB-3"]));

        let blocked = run(&store, "list_tasks", json!({ "project": "WEB", "blocked": true })).unwrap();
        assert_eq!(ids(&blocked), ["WEB-3"]);
        let free = run(&store, "list_tasks", json!({ "project": "WEB", "blocked": false })).unwrap();
        assert_eq!(ids(&free), ["WEB-1", "WEB-2"]);
        let children = run(&store, "list_tasks", json!({ "project": "WEB", "parent": "WEB-1" })).unwrap();
        assert_eq!(ids(&children), ["WEB-3"]);

        run(&store, "update_task", json!({ "id": "WEB-2", "status": "done" })).unwrap();
        let build = run(&store, "get_task", json!({ "id": "WEB-3" })).unwrap();
        assert!(build.get("blocked").is_none(), "{build}");
        assert_eq!(build["blocked_by"], json!(["WEB-2"]));

        // "blocks" edits the other item's blockers.
        let epic = run(&store, "update_task", json!({ "id": "WEB-1", "add_blocks": ["WEB-2"] })).unwrap();
        assert_eq!(epic["blocks"], json!(["WEB-2"]));
        let epic = run(&store, "update_task", json!({ "id": "WEB-1", "remove_blocks": "WEB-2" })).unwrap();
        assert!(epic.get("blocks").is_none(), "{epic}");

        let build = run(
            &store,
            "update_task",
            json!({ "id": "WEB-3", "parent": "", "add_blocked_by": ["WEB-1"], "remove_blocked_by": ["WEB-2"] }),
        )
        .unwrap();
        assert!(build.get("parent").is_none());
        assert_eq!(build["blocked_by"], json!(["WEB-1"]));
        let build = run(&store, "update_task", json!({ "id": "WEB-3", "blocked_by": [] })).unwrap();
        assert!(build.get("blocked_by").is_none() && build.get("blocked").is_none());
    }

    #[test]
    fn a_refused_link_changes_nothing() {
        let store = store();
        let book = store.create_project("Book".into()).unwrap();
        store.update_project(Project { key: "BOOK".into(), ..book }).unwrap();
        run(&store, "create_task", json!({ "project": "WEB", "title": "A" })).unwrap();
        run(&store, "create_task", json!({ "project": "WEB", "title": "B", "blocked_by": ["WEB-1"] })).unwrap();
        run(&store, "create_task", json!({ "project": "BOOK", "title": "Other" })).unwrap();

        let error =
            run(&store, "create_task", json!({ "project": "WEB", "title": "C", "parent": "BOOK-1" })).unwrap_err();
        assert!(error.to_string().contains("own project"), "{error}");
        assert!(
            run(&store, "create_task", json!({ "project": "WEB", "title": "C", "blocked_by": ["WEB-9"] })).is_err()
        );
        assert_eq!(ids(&run(&store, "list_tasks", json!({ "project": "WEB" })).unwrap()), ["WEB-1", "WEB-2"]);

        let loops = json!({ "id": "WEB-1", "title": "Renamed", "status": "done", "add_blocked_by": ["WEB-2"] });
        let error = run(&store, "update_task", loops).unwrap_err();
        assert!(error.to_string().contains("WEB-2 is already waiting on WEB-1"), "{error}");
        // A bad field elsewhere in the edit leaves the links alone too.
        for bad in [json!({ "title": " " }), json!({ "due": "2026-13-01" }), json!({ "priority": "huge" })] {
            let mut args = bad.clone();
            args["id"] = json!("WEB-1");
            args["parent"] = json!("WEB-2");
            assert!(run(&store, "update_task", args).is_err(), "{bad}");
        }
        let a = run(&store, "get_task", json!({ "id": "WEB-1" })).unwrap();
        assert_eq!((a["title"].as_str(), a["status"].as_str()), (Some("A"), Some("todo")));
        assert!(a.get("parent").is_none() && a.get("blocked_by").is_none(), "{a}");
    }

    #[test]
    fn relationship_options_parse() {
        assert_eq!(
            parse_command(&argv("add|WEB|T|--parent|WEB-1|--blocked-by|WEB-2,WEB-3")).unwrap(),
            Command::Tool(
                "create_task",
                json!({ "project": "WEB", "title": "T", "parent": "WEB-1", "blocked_by": ["WEB-2", "WEB-3"] })
            )
        );
        let edit = "edit|WEB-1|--no-parent|--add-blocked-by|WEB-2|--remove-blocked-by|WEB-3\
                    |--add-blocks|WEB-4|--remove-blocks|WEB-5";
        assert_eq!(
            parse_command(&argv(edit)).unwrap(),
            Command::Tool(
                "update_task",
                json!({
                    "id": "WEB-1", "parent": "", "add_blocked_by": ["WEB-2"], "remove_blocked_by": ["WEB-3"],
                    "add_blocks": ["WEB-4"], "remove_blocks": ["WEB-5"]
                })
            )
        );
        assert_eq!(
            parse_command(&argv("edit|WEB-1|--blocked-by|")).unwrap(),
            Command::Tool("update_task", json!({ "id": "WEB-1", "blocked_by": [] }))
        );
        assert_eq!(
            parse_command(&argv("tasks|WEB|--blocked")).unwrap(),
            Command::Tool("list_tasks", json!({ "project": "WEB", "blocked": true }))
        );
        assert_eq!(
            parse_command(&argv("tasks|WEB|--unblocked|--parent|WEB-1")).unwrap(),
            Command::Tool("list_tasks", json!({ "project": "WEB", "blocked": false, "parent": "WEB-1" }))
        );
    }

    #[test]
    fn agents_add_show_and_find_missing_evidence() {
        let store = store();
        let pr = "https://github.com/a/web/pull/46";
        let log = r"C:\proof\run, final.log";
        let created = run(&store, "create_task", json!({ "project": "WEB", "title": "A", "evidence": [pr] })).unwrap();
        assert_eq!(created["evidence"], json!([pr]));
        run(&store, "create_task", json!({ "project": "WEB", "title": "B" })).unwrap();
        run(&store, "update_task", json!({ "id": "WEB-2", "status": "done" })).unwrap();

        let unproven = json!({ "project": "WEB", "status": "done", "no_evidence": true });
        assert_eq!(ids(&run(&store, "list_tasks", unproven.clone()).unwrap()), ["WEB-2"]);
        // A single string is one target, commas and all.
        let b = run(&store, "update_task", json!({ "id": "WEB-2", "add_evidence": log })).unwrap();
        assert_eq!(b["evidence"], json!([log]));
        assert!(ids(&run(&store, "list_tasks", unproven).unwrap()).is_empty());

        let a = run(&store, "update_task", json!({ "id": "WEB-1", "remove_evidence": [pr] })).unwrap();
        assert!(a.get("evidence").is_none(), "{a}");

        // Refused evidence saves nothing else, and creates nothing.
        let twice = json!({ "id": "WEB-2", "title": "Renamed", "add_evidence": [log] });
        assert!(run(&store, "update_task", twice).unwrap_err().to_string().contains("already has"));
        let missing = json!({ "id": "WEB-2", "title": "Renamed", "remove_evidence": [pr] });
        assert!(run(&store, "update_task", missing).unwrap_err().to_string().contains(log));
        assert_eq!(run(&store, "get_task", json!({ "id": "WEB-2" })).unwrap()["title"], "B");
        for bad in [json!([pr, pr]), json!([" "])] {
            assert!(run(&store, "create_task", json!({ "project": "WEB", "title": "C", "evidence": bad })).is_err());
        }
        let all = json!({ "project": "WEB", "include_done": true });
        assert_eq!(ids(&run(&store, "list_tasks", all).unwrap()), ["WEB-1", "WEB-2"]);
    }

    #[test]
    fn evidence_options_parse_without_splitting_on_commas() {
        assert_eq!(
            parse_command(&argv("add|WEB|T|--evidence|a,b.log|--evidence|https://x.test")).unwrap(),
            Command::Tool(
                "create_task",
                json!({ "project": "WEB", "title": "T", "evidence": ["a,b.log", "https://x.test"] })
            )
        );
        assert_eq!(
            parse_command(&argv("edit|WEB-1|--add-evidence|a,b.log|--remove-evidence|old")).unwrap(),
            Command::Tool(
                "update_task",
                json!({ "id": "WEB-1", "add_evidence": ["a,b.log"], "remove_evidence": ["old"] })
            )
        );
        assert_eq!(
            parse_command(&argv("tasks|WEB|--no-evidence")).unwrap(),
            Command::Tool("list_tasks", json!({ "project": "WEB", "no_evidence": true }))
        );
    }

    fn argv(line: &str) -> Vec<String> {
        line.split('|').map(str::to_string).collect()
    }

    #[test]
    fn command_lines_become_tool_calls() {
        assert_eq!(parse_command(&[]).unwrap(), Command::Help);
        assert_eq!(
            parse_command(&argv("add|WEB|Fix the header|--label|Bug,Design|--priority|high|--top")).unwrap(),
            Command::Tool(
                "create_task",
                json!({
                    "project": "WEB", "title": "Fix the header", "labels": ["Bug", "Design"], "priority": "high", "top": true
                })
            )
        );
        assert_eq!(
            parse_command(&argv("edit|WEB-1|--add-label|Bug|--add-label|Docs|--no-due|--append-notes|Done.")).unwrap(),
            Command::Tool(
                "update_task",
                json!({ "id": "WEB-1", "add_labels": ["Bug", "Docs"], "due": "", "append_notes": "Done." })
            )
        );
        assert_eq!(
            parse_command(&argv("move|WEB-1|In|Progress")).unwrap(),
            Command::Tool("update_task", json!({ "id": "WEB-1", "status": "In Progress" }))
        );
        assert_eq!(
            parse_command(&argv("tasks|WEB|--all")).unwrap(),
            Command::Tool("list_tasks", json!({ "project": "WEB", "include_done": true }))
        );
        assert!(matches!(parse_command(&argv("delete|WEB-1")).unwrap(), Command::Refused(_)));
        assert_eq!(
            parse_command(&argv("archive|WEB-1")).unwrap(),
            Command::Tool("archive_task", json!({ "id": "WEB-1" }))
        );
        assert_eq!(
            parse_command(&argv("restore|WEB-1")).unwrap(),
            Command::Tool("restore_task", json!({ "id": "WEB-1" }))
        );
        assert_eq!(
            parse_command(&argv("tasks|WEB|--archived")).unwrap(),
            Command::Tool("list_tasks", json!({ "project": "WEB", "archived": true }))
        );
        assert_eq!(
            parse_command(&argv("delete|WEB-1|--yes")).unwrap(),
            Command::Tool("delete_task", json!({ "id": "WEB-1" }))
        );
        assert!(parse_command(&argv("add|WEB")).is_err());
        assert!(parse_command(&argv("edit|WEB-1|--title")).is_err());
        assert!(parse_command(&argv("frobnicate")).is_err());
    }

    #[test]
    fn mcp_lists_tools_and_answers_calls() {
        let store = store();
        let init = handle_mcp(&store, &json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18" } })).unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "openboard");
        // A release build sets OPENBOARD_VERSION from its tag; other builds report the crate's version.
        let version = option_env!("OPENBOARD_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"));
        assert_eq!(init["result"]["serverInfo"]["version"], version);
        assert!(init["result"]["instructions"].as_str().unwrap().contains("WEB-12"));
        assert!(handle_mcp(&store, &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).is_none());

        let list = handle_mcp(&store, &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).unwrap();
        let names: Vec<&str> =
            list["result"]["tools"].as_array().unwrap().iter().filter_map(|t| t["name"].as_str()).collect();
        assert_eq!(
            names,
            [
                "list_projects",
                "list_tasks",
                "get_task",
                "search_tasks",
                "create_task",
                "update_task",
                "archive_task",
                "restore_task"
            ]
        );

        let created = handle_mcp(
            &store,
            &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": { "name": "create_task", "arguments": { "project": "WEB", "title": "From MCP" } } }),
        )
        .unwrap();
        assert_eq!(created["result"]["isError"], false);
        assert!(created["result"]["content"][0]["text"].as_str().unwrap().contains("WEB-1"));

        let refused = handle_mcp(
            &store,
            &json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call",
            "params": { "name": "delete_task", "arguments": { "id": "WEB-1" } } }),
        )
        .unwrap();
        assert_eq!(refused["result"]["isError"], true);
        let bad = handle_mcp(
            &store,
            &json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/call",
            "params": { "name": "update_task", "arguments": { "id": "WEB-1", "priority": "huge" } } }),
        )
        .unwrap();
        assert_eq!(bad["result"]["isError"], true);
        let unknown = handle_mcp(&store, &json!({ "jsonrpc": "2.0", "id": 6, "method": "resources/list" })).unwrap();
        assert_eq!(unknown["error"]["code"], -32601);
    }
}

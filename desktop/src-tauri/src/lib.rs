//! OpenBoard for Windows: a thin Tauri shell around `openboard-core`.
//!
//! All rules and storage live in the core. The UI talks to it through one command, `core_call`,
//! which takes a method name and a JSON object of named arguments and returns the core's own
//! (serde) types as JSON. That keeps this file a table, not a second copy of the app's logic.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use openboard_core::{ImportMode, NewProject, PinKind, Project, ProjectStore, TaskItem, TaskLabel, TaskStatus};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tauri::{Emitter, Manager, State};

struct Store(Arc<ProjectStore>);

fn arg<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    let value = args.get(key).cloned().unwrap_or(Value::Null);
    serde_json::from_value(value).map_err(|error| format!("Bad argument '{key}': {error}"))
}

fn out<T: serde::Serialize>(result: Result<T, openboard_core::CoreError>) -> Result<Value, String> {
    let value = result.map_err(|error| error.to_string())?;
    serde_json::to_value(value).map_err(|error| error.to_string())
}

/// One call into the core: `method` is the store method's name, `args` its named arguments.
#[tauri::command]
fn core_call(store: State<'_, Store>, method: String, args: Value) -> Result<Value, String> {
    let s = &store.0;
    let a = &args;
    match method.as_str() {
        "projects" => out(s.projects(arg(a, "include_archived")?)),
        "create_project" => out(s.create_project(arg(a, "name")?)),
        "create_project_from" => out(s.create_project_from(arg::<NewProject>(a, "draft")?)),
        "suggest_project_key" => out(s.suggest_project_key(arg(a, "name")?)),
        "rename_project" => out(s.rename_project(arg(a, "id")?, arg(a, "name")?)),
        "update_project" => out(s.update_project(arg::<Project>(a, "project")?)),
        "move_project" => out(s.move_project(arg(a, "id")?, arg(a, "index")?)),
        "set_project_archived" => out(s.set_project_archived(arg(a, "id")?, arg(a, "archived")?)),
        "delete_project" => out(s.delete_project(arg(a, "id")?)),

        "labels" => out(s.labels(arg(a, "project_id")?)),
        "create_label" => out(s.create_label(arg(a, "project_id")?, arg(a, "name")?, arg(a, "color")?)),
        "update_label" => out(s.update_label(arg::<TaskLabel>(a, "label")?)),
        "delete_label" => out(s.delete_label(arg(a, "id")?)),
        "set_task_labels" => out(s.set_task_labels(arg(a, "task_id")?, arg(a, "label_ids")?)),

        "lanes" => out(s.lanes(arg(a, "project_id")?)),
        "create_lane" => out(s.create_lane(arg(a, "project_id")?, arg(a, "name")?, arg::<TaskStatus>(a, "status")?)),
        "rename_lane" => out(s.rename_lane(arg(a, "id")?, arg(a, "name")?)),
        "set_lane_status" => out(s.set_lane_status(arg(a, "id")?, arg::<TaskStatus>(a, "status")?)),
        "move_lane" => out(s.move_lane(arg(a, "id")?, arg(a, "index")?)),
        "delete_lane" => out(s.delete_lane(arg(a, "id")?, arg(a, "move_tasks_to")?)),

        "tasks" => out(s.tasks(arg(a, "project_id")?)),
        "create_task" => out(s.create_task(arg(a, "lane_id")?, arg(a, "title")?, arg(a, "at_top")?)),
        "update_task" => out(s.update_task(arg::<TaskItem>(a, "task")?)),
        "move_task" => out(s.move_task(arg(a, "id")?, arg(a, "lane_id")?, arg(a, "index")?)),
        "set_task_status" => out(s.set_task_status(arg(a, "id")?, arg::<TaskStatus>(a, "status")?)),
        "delete_task" => out(s.delete_task(arg(a, "id")?)),
        "archive_task" => out(s.archive_task(arg(a, "id")?)),
        "restore_task" => out(s.restore_task(arg(a, "id")?)),
        "archived_tasks" => out(s.archived_tasks(arg(a, "project_id")?)),
        "task_history" => out(s.task_history(arg(a, "task_id")?)),
        "set_task_parent" => out(s.set_task_parent(arg(a, "id")?, arg(a, "parent_id")?)),
        "set_task_blockers" => out(s.set_task_blockers(arg(a, "id")?, arg(a, "blocker_ids")?)),
        "add_task_evidence" => out(s.add_task_evidence(arg(a, "id")?, arg(a, "target")?)),
        "remove_task_evidence" => out(s.remove_task_evidence(arg(a, "id")?, arg(a, "target")?)),

        "modules" => out(s.modules(arg(a, "project_id")?)),
        "create_module" => out(s.create_module(arg(a, "project_id")?, arg(a, "name")?, arg(a, "description")?)),
        "update_module" => out(s.update_module(arg(a, "module")?)),
        "delete_module" => out(s.delete_module(arg(a, "id")?)),

        "pins" => out(s.pins(arg(a, "project_id")?)),
        "pin_item" => out(s.pin_item(arg::<PinKind>(a, "kind")?, arg(a, "item_id")?)),
        "unpin_item" => out(s.unpin_item(arg::<PinKind>(a, "kind")?, arg(a, "item_id")?)),
        "move_pin" => out(s.move_pin(arg(a, "id")?, arg(a, "index")?)),

        "search" => out(s.search(arg(a, "query")?, arg(a, "limit")?)),
        _ => Err(format!("Unknown method '{method}'.")),
    }
}

/// Writes everything (or one project) as JSON to a file the user picked.
#[tauri::command]
fn export_file(store: State<'_, Store>, path: String, project_id: Option<String>) -> Result<(), String> {
    let json = match project_id {
        Some(id) => store.0.export_project_json(id),
        None => store.0.export_json(),
    }
    .map_err(|error| error.to_string())?;
    std::fs::write(path, json).map_err(|error| error.to_string())
}

/// Reads an export file the user picked, merging it in or replacing everything.
#[tauri::command]
fn import_file(store: State<'_, Store>, path: String, mode: ImportMode) -> Result<Value, String> {
    let json = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
    out(store.0.import_json(json, mode))
}

/// Opens a web link in the default browser. Anything else is refused: a stored file path must never
/// be able to run.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    if !openboard_core::is_web_link(&url) {
        return Err("Only http and https links can be opened.".into());
    }
    open_in_browser(&url)
}

#[cfg(windows)]
fn open_in_browser(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, target) = (wide("open"), wide(url));
    // SAFETY: both strings are NUL-terminated and outlive the call; the other pointers may be null.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    // ShellExecuteW reports success as a value above 32.
    if result as isize > 32 { Ok(()) } else { Err("Windows couldn't open the link.".into()) }
}

#[cfg(not(windows))]
fn open_in_browser(_url: &str) -> Result<(), String> {
    Err("Opening links is only built for Windows.".into())
}

/// Where the data lives, for the About box.
#[tauri::command]
fn store_path() -> String {
    resolve_store_path()
}

/// How to connect the coding clients to `openboard mcp`, for Settings.
#[derive(serde::Serialize)]
struct AgentSetup {
    /// What starts `openboard`: the copy installed beside the app, else the name for the PATH.
    command: String,
    /// Whether the copy beside the app was found.
    found: bool,
    clients: Vec<openboard_core::connect::ClientSetup>,
}

#[tauri::command]
fn agent_setups() -> AgentSetup {
    let name = if cfg!(windows) { "openboard.exe" } else { "openboard" };
    let beside_app = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|folder| folder.join(name)))
        .filter(|path| path.is_file());
    let found = beside_app.is_some();
    let command = beside_app.map_or_else(|| "openboard".to_string(), |path| path.to_string_lossy().into_owned());
    AgentSetup { clients: openboard_core::connect::setups(&command), command, found }
}

fn resolve_store_path() -> String {
    std::env::var("OPENBOARD_STORE")
        .ok()
        .filter(|path| !path.is_empty())
        .unwrap_or_else(openboard_core::cli::default_store)
}

pub fn run() {
    let path = resolve_store_path();
    if let Some(folder) = PathBuf::from(&path).parent() {
        let _ = std::fs::create_dir_all(folder);
    }
    let store = match ProjectStore::open(path.clone()) {
        Ok(store) => store,
        Err(error) => {
            eprintln!("OpenBoard could not open {path}: {error}");
            std::process::exit(1);
        }
    };

    // For development: load a JSON export (like samples/sample-data.json) into an empty store.
    if let Ok(seed) = std::env::var("OPENBOARD_SEED")
        && store.projects(true).map(|p| p.is_empty()).unwrap_or(false)
        && let Ok(json) = std::fs::read_to_string(&seed)
    {
        let _ = store.import_json(json, ImportMode::Merge);
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Store(store.clone()))
        .invoke_handler(tauri::generate_handler![core_call, export_file, import_file, open_link, store_path, agent_setups])
        .setup(move |app| {
            // The agent command and MCP server write to the same file from another process. SQLite's
            // data_version changes when another connection wrote, so poll it and tell the window.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut last = store.data_version().unwrap_or(0);
                loop {
                    std::thread::sleep(Duration::from_millis(700));
                    if let Ok(now) = store.data_version()
                        && now != last
                    {
                        last = now;
                        let _ = handle.emit("store-changed", json!({}));
                    }
                }
            });
            let _ = app.get_webview_window("main");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running OpenBoard");
}

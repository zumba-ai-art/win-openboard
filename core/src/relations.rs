//! The rules for links between work items: a task's parent, and the tasks that block it. Both stay
//! inside one project and never form a loop. Whether a task counts as blocked is part of reading it
//! (`db.rs`), so it follows its blockers without anything being saved.

use rusqlite::Connection;

use crate::db;
use crate::error::CoreError;
use crate::model::TaskItem;

/// `WEB-12`, as messages and History name a task.
pub(crate) fn code(conn: &Connection, task: &TaskItem) -> Result<String, CoreError> {
    Ok(format!("{}-{}", db::project(conn, &task.project_id)?.key, task.number))
}

/// Whether `parent_id` may become the parent of `task`.
pub(crate) fn check_parent(conn: &Connection, task: &TaskItem, parent_id: &str) -> Result<(), CoreError> {
    if parent_id == task.id {
        return Err(CoreError::invalid("A work item can't be its own parent."));
    }
    let parent = db::task(conn, parent_id)?;
    if parent.project_id != task.project_id {
        return Err(CoreError::invalid("A work item can only have a parent in its own project."));
    }
    if db::is_under(conn, &parent.id, &task.id)? {
        return Err(CoreError::invalid(format!(
            "{} is already under {}, so it can't be its parent.",
            code(conn, &parent)?,
            code(conn, task)?
        )));
    }
    Ok(())
}

/// Whether `blocker_id` may block `task`.
pub(crate) fn check_blocker(conn: &Connection, task: &TaskItem, blocker_id: &str) -> Result<(), CoreError> {
    if blocker_id == task.id {
        return Err(CoreError::invalid("A work item can't block itself."));
    }
    let blocker = db::task(conn, blocker_id)?;
    if blocker.project_id != task.project_id {
        return Err(CoreError::invalid("A work item can only be blocked by items in its own project."));
    }
    if db::waits_on(conn, &blocker.id, &task.id)? {
        return Err(CoreError::invalid(format!(
            "{} is already waiting on {}, so it can't block it.",
            code(conn, &blocker)?,
            code(conn, task)?
        )));
    }
    Ok(())
}

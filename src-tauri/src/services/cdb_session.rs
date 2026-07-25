use std::{
    collections::HashMap,
    fs,
    path::Path,
    sync::{Arc, Mutex},
};

use tauri::AppHandle;
use ygopro_cdb_encode_rs::YgoProCdb;

use crate::{
    models::cdb::OpenCdbTabResponse,
    repository::cdb as cdb_repository,
    session::cdb::{
        app_temp_dir, basename, build_temp_path_in_dir, canonicalize_path, cleanup_temp_path,
        ensure_parent_dir, remove_session, replace_session, with_session_meta, CdbSessionMeta,
        OpenCdbSessions,
    },
};

pub fn open_cdb_tab(
    app: &AppHandle,
    sessions: &OpenCdbSessions,
    tab_id: String,
    path: String,
) -> Result<OpenCdbTabResponse, String> {
    let session_dir = app_temp_dir(app)?;
    open_cdb_tab_in_dir(sessions, &session_dir, tab_id, path)
}

pub fn create_cdb_tab(
    app: &AppHandle,
    sessions: &OpenCdbSessions,
    tab_id: String,
    path: String,
) -> Result<OpenCdbTabResponse, String> {
    let session_dir = app_temp_dir(app)?;
    create_cdb_tab_in_dir(sessions, &session_dir, tab_id, path)
}

pub fn close_cdb_tab(sessions: &OpenCdbSessions, tab_id: String) -> Result<(), String> {
    if let Some(session) = remove_session(sessions, &tab_id)? {
        // Drop the CDB instance before deleting the file — on Windows the
        // SQLite connection holds a file lock that prevents deletion.
        drop(session.cdb);
        cleanup_temp_path(&session.working_path);
    }
    Ok(())
}

pub fn save_cdb_tab(sessions: &OpenCdbSessions, tab_id: String) -> Result<(), String> {
    with_session_meta(sessions, &tab_id, |session| {
        let target_path = Path::new(&session.path);
        ensure_parent_dir(target_path)?;
        // Lock the CDB to ensure no write transaction is in flight
        let _cdb_guard = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        fs::copy(&session.working_path, target_path).map_err(|err| err.to_string())?;
        Ok(())
    })
}

pub(crate) fn open_cdb_tab_in_dir(
    sessions: &OpenCdbSessions,
    session_dir: &Path,
    tab_id: String,
    path: String,
) -> Result<OpenCdbTabResponse, String> {
    let original_path = canonicalize_path(&path);
    let temp_path = build_temp_path_in_dir(session_dir, &tab_id)?;
    ensure_parent_dir(&temp_path)?;
    fs::copy(&original_path, &temp_path).map_err(|err| err.to_string())?;

    let cdb = cdb_repository::open_cdb(&temp_path)?;
    let response = build_open_response(&original_path, &cdb)?;
    register_session(
        sessions,
        tab_id,
        CdbSessionMeta {
            path: original_path,
            working_path: temp_path,
            cdb: Arc::new(Mutex::new(cdb)),
        },
    )?;

    Ok(response)
}

pub(crate) fn create_cdb_tab_in_dir(
    sessions: &OpenCdbSessions,
    session_dir: &Path,
    tab_id: String,
    path: String,
) -> Result<OpenCdbTabResponse, String> {
    let original_path = Path::new(path.trim()).to_path_buf();
    ensure_parent_dir(&original_path)?;

    let temp_path = build_temp_path_in_dir(session_dir, &tab_id)?;
    ensure_parent_dir(&temp_path)?;

    let cdb = cdb_repository::create_cdb(&temp_path)?;

    fs::copy(&temp_path, &original_path).map_err(|err| err.to_string())?;

    register_session(
        sessions,
        tab_id,
        CdbSessionMeta {
            path: original_path.to_string_lossy().to_string(),
            working_path: temp_path,
            cdb: Arc::new(Mutex::new(cdb)),
        },
    )?;

    Ok(OpenCdbTabResponse {
        name: basename(original_path.to_string_lossy().as_ref()),
        cached_cards: Vec::new(),
        cached_total: 0,
    })
}

fn build_open_response(original_path: &str, cdb: &YgoProCdb) -> Result<OpenCdbTabResponse, String> {
    let (cached_cards, cached_total) = cdb
        .query_raw_page("1=1", &HashMap::new(), 1, 50)
        .map_err(|err| err.to_string())?;
    Ok(OpenCdbTabResponse {
        name: basename(original_path),
        cached_cards,
        cached_total,
    })
}

fn register_session(
    sessions: &OpenCdbSessions,
    tab_id: String,
    session: CdbSessionMeta,
) -> Result<(), String> {
    if let Some(previous) = replace_session(sessions, tab_id, session)? {
        cleanup_temp_path(&previous.working_path);
    }
    Ok(())
}

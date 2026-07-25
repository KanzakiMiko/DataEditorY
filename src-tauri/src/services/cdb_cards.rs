use std::path::Path;

use crate::{
    models::cdb::{
        CardDto, CreateCdbFromCardsRequest, DeleteCardsRequest, GetCardsByIdsRequest,
        ModifyCardsRequest, QueryCardsRequest, SearchCardsPageRequest, SearchCardsPageResponse,
        UndoModifyOperationRequest,
    },
    repository::cdb as cdb_repository,
    session::cdb::{with_session_meta, OpenCdbSessions},
};

const PAGE_SIZE_DEFAULT: u32 = 50;
const PAGE_SIZE_MAX: u32 = 200;

pub fn search_cards_page(
    sessions: &OpenCdbSessions,
    request: SearchCardsPageRequest,
) -> Result<SearchCardsPageResponse, String> {
    with_session_meta(sessions, &request.tab_id, |session| {
        let cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        let page = request.page.unwrap_or(1).max(1);
        let page_size = request
            .page_size
            .unwrap_or(PAGE_SIZE_DEFAULT)
            .clamp(1, PAGE_SIZE_MAX);
        let (cards, total) = cdb
            .query_raw_page(&request.where_clause, &request.params, page, page_size)
            .map_err(|err| err.to_string())?;
        Ok(SearchCardsPageResponse { cards, total })
    })
}

pub fn query_cards_raw(
    sessions: &OpenCdbSessions,
    request: QueryCardsRequest,
) -> Result<Vec<CardDto>, String> {
    with_session_meta(sessions, &request.tab_id, |session| {
        let cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        cdb.query_raw(&request.query_clause, &request.params)
            .map_err(|err| err.to_string())
    })
}

pub fn get_card_by_id(
    sessions: &OpenCdbSessions,
    tab_id: String,
    card_id: u32,
) -> Result<Option<CardDto>, String> {
    with_session_meta(sessions, &tab_id, |session| {
        let cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        cdb.find_by_id(card_id).map_err(|err| err.to_string())
    })
}

pub fn get_cards_by_ids(
    sessions: &OpenCdbSessions,
    request: GetCardsByIdsRequest,
) -> Result<Vec<CardDto>, String> {
    with_session_meta(sessions, &request.tab_id, |session| {
        let cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        cdb.find_by_ids(&request.card_ids)
            .map_err(|err| err.to_string())
    })
}

pub fn modify_cards(sessions: &OpenCdbSessions, request: ModifyCardsRequest) -> Result<(), String> {
    with_session_meta(sessions, &request.tab_id, |session| {
        let mut cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        cdb.add_cards(&request.cards).map_err(|err| err.to_string())
    })
}

pub fn delete_cards(sessions: &OpenCdbSessions, request: DeleteCardsRequest) -> Result<(), String> {
    with_session_meta(sessions, &request.tab_id, |session| {
        let mut cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        cdb.remove_cards(&request.card_ids)
            .map_err(|err| err.to_string())
    })
}

pub fn create_cdb_from_cards(request: CreateCdbFromCardsRequest) -> Result<(), String> {
    cdb_repository::recreate_cdb_with_cards(Path::new(&request.output_path), &request.cards)
}

pub fn undo_modify_operation(
    sessions: &OpenCdbSessions,
    request: UndoModifyOperationRequest,
) -> Result<(), String> {
    with_session_meta(sessions, &request.tab_id, |session| {
        let mut cdb = session
            .cdb
            .lock()
            .map_err(|_| "Failed to acquire CDB lock".to_string())?;
        cdb.undo_modify(&request.cards_to_restore, &request.ids_to_delete)
            .map_err(|err| err.to_string())
    })
}

//! Public API tests for engine lifecycle, limits and events.

use std::sync::Arc;
use zip_engine::{
    ContextConfig, DocumentLifecycle, Engine, EngineConfig, EngineError, EngineEvent, PageConfig,
    ViewportSize,
};

fn drain(engine: &mut Engine) -> Vec<EngineEvent> {
    std::iter::from_fn(|| engine.next_event()).collect()
}

#[test]
fn page_navigation_emits_ordered_lifecycle() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();

    assert_eq!(
        engine.page(page).unwrap().lifecycle(),
        DocumentLifecycle::Empty
    );
    assert_eq!(engine.page(page).unwrap().url(), None);

    let navigation = engine.navigate(page, " ABOUT:BLANK ").unwrap();
    let events = drain(&mut engine);

    assert_eq!(events.len(), 7);
    assert!(matches!(
        &events[0],
        EngineEvent::PageCreated { page: created, .. } if *created == page
    ));
    assert!(matches!(
        &events[1],
        EngineEvent::NavigationStarted { page: p, navigation: n, url }
            if *p == page && *n == navigation && &**url == "about:blank"
    ));
    assert!(matches!(
        &events[2],
        EngineEvent::LifecycleChanged {
            lifecycle: DocumentLifecycle::Loading,
            ..
        }
    ));
    assert!(matches!(
        &events[3],
        EngineEvent::NavigationCommitted { page: p, navigation: n, .. }
            if *p == page && *n == navigation
    ));
    assert!(matches!(
        &events[4],
        EngineEvent::LifecycleChanged {
            lifecycle: DocumentLifecycle::Interactive,
            ..
        }
    ));
    assert!(matches!(
        &events[5],
        EngineEvent::LifecycleChanged {
            lifecycle: DocumentLifecycle::Complete,
            ..
        }
    ));
    assert!(matches!(
        &events[6],
        EngineEvent::NavigationFinished { page: p, navigation: n, .. }
            if *p == page && *n == navigation
    ));

    let page = engine.page(page).unwrap();
    assert_eq!(page.lifecycle(), DocumentLifecycle::Complete);
    assert_eq!(page.url(), Some("about:blank"));
    assert_eq!(page.viewport(), ViewportSize::default());
    assert!(page.has_document());
    assert_eq!(page.title(), None);
}

#[test]
fn loads_data_html_into_a_page_document() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    let url = "data:text/html;charset=utf-8,%3Ctitle%3ECaf%C3%A9%3C%2Ftitle%3E%3Cp%3EBody";

    engine.navigate(page, url).unwrap();
    {
        let page = engine.page(page).unwrap();
        assert!(page.has_document());
        assert_eq!(page.title(), Some("Café"));
        assert_eq!(page.url(), Some(url));
        assert_eq!(page.lifecycle(), DocumentLifecycle::Complete);
    }

    let events = drain(&mut engine);
    assert!(events.iter().any(|event| matches!(
        event,
        EngineEvent::NavigationFinished { page: finished, .. } if *finished == page
    )));
}

#[test]
fn navigation_rejects_unsupported_and_invalid_urls() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    drain(&mut engine);

    assert!(matches!(
        engine.navigate(page, "https://example.test/"),
        Err(EngineError::UnsupportedScheme { scheme }) if scheme == "https"
    ));
    assert!(matches!(
        engine.navigate(page, "not a url"),
        Err(EngineError::InvalidUrl { .. })
    ));
    assert!(matches!(
        engine.navigate(page, "about:config"),
        Err(EngineError::UnsupportedUrl { .. })
    ));
    assert!(matches!(
        engine.navigate(page, "data:text/plain,hello"),
        Err(EngineError::UnsupportedUrl { .. })
    ));
    assert!(matches!(
        engine.navigate(page, "data:text/html;base64,PGgxPg=="),
        Err(EngineError::UnsupportedUrl { .. })
    ));

    assert_eq!(
        engine.page(page).unwrap().lifecycle(),
        DocumentLifecycle::Empty
    );
    assert!(drain(&mut engine).is_empty());
}

#[test]
fn limits_and_unknown_identifiers_return_typed_errors() {
    let mut engine = Engine::new(EngineConfig {
        max_contexts: 1,
        ..EngineConfig::default()
    });
    let context = engine
        .create_context(ContextConfig {
            max_pages: 1,
            ..ContextConfig::default()
        })
        .unwrap();
    assert!(matches!(
        engine.create_context(ContextConfig::default()),
        Err(EngineError::ContextLimitReached { limit: 1 })
    ));
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    assert!(matches!(
        engine.create_page(context, PageConfig::default()),
        Err(EngineError::PageLimitReached { context: c, limit: 1 }) if c == context
    ));

    let missing_page = zip_engine::PageId::from_raw(999).unwrap();
    assert!(matches!(
        engine.navigate(missing_page, "about:blank"),
        Err(EngineError::UnknownPage(id)) if id == missing_page
    ));
    let missing_context = zip_engine::ContextId::from_raw(999).unwrap();
    assert!(matches!(
        engine.create_page(missing_context, PageConfig::default()),
        Err(EngineError::UnknownContext(id)) if id == missing_context
    ));
    assert_eq!(engine.page(page).unwrap().id(), page);
    assert_eq!(engine.page_count(), 1);
    assert_eq!(engine.context_count(), 1);
}

#[test]
fn event_queue_applies_backpressure_without_state_changes() {
    let mut engine = Engine::new(EngineConfig {
        max_contexts: 1,
        max_events: 1,
    });
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();

    assert!(matches!(
        engine.create_page(context, PageConfig::default()),
        Err(EngineError::EventQueueFull { limit: 1 })
    ));
    assert_eq!(engine.page_count(), 1);
    assert!(matches!(
        engine.navigate(page, "about:blank"),
        Err(EngineError::EventQueueFull { limit: 1 })
    ));
    assert_eq!(
        engine.page(page).unwrap().lifecycle(),
        DocumentLifecycle::Empty
    );

    drain(&mut engine);
    assert!(engine.create_page(context, PageConfig::default()).is_ok());
}

#[test]
fn closing_a_page_discards_its_pending_events() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    engine.navigate(page, "about:blank").unwrap();

    engine.close_page(page).unwrap();
    let events = drain(&mut engine);
    assert_eq!(events.len(), 1);
    assert!(matches!(
        &events[0],
        EngineEvent::PageClosed { page: closed, context: owner } if *closed == page && *owner == context
    ));
    assert!(engine.page(page).is_none());
    assert!(engine.context(context).unwrap().pages().is_empty());
    assert!(matches!(
        engine.close_page(page),
        Err(EngineError::UnknownPage(id)) if id == page
    ));
}

#[test]
fn closing_a_context_closes_its_pages() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let first = engine.create_page(context, PageConfig::default()).unwrap();
    let second = engine.create_page(context, PageConfig::default()).unwrap();
    drain(&mut engine);

    engine.close_context(context).unwrap();
    let events = drain(&mut engine);
    assert_eq!(events.len(), 2);
    assert!(
        events
            .iter()
            .all(|event| matches!(event, EngineEvent::PageClosed { .. }))
    );
    assert!(engine.page(first).is_none());
    assert!(engine.page(second).is_none());
    assert!(engine.context(context).is_none());
}

#[test]
fn viewport_changes_are_deduplicated_and_queued() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    drain(&mut engine);

    let viewport = ViewportSize::new(800, 600);
    engine.set_viewport(page, viewport).unwrap();
    engine.set_viewport(page, viewport).unwrap();
    let events = drain(&mut engine);
    assert_eq!(events.len(), 1);
    assert!(matches!(
        &events[0],
        EngineEvent::ViewportChanged { page: changed, viewport: size }
            if *changed == page && *size == viewport
    ));
    assert_eq!(engine.page(page).unwrap().viewport(), viewport);
}

#[test]
fn closing_a_page_works_when_its_events_fill_the_queue() {
    let mut engine = Engine::new(EngineConfig {
        max_contexts: 1,
        max_events: 7,
    });
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    engine.navigate(page, "about:blank").unwrap();

    engine.close_page(page).unwrap();
    let events = drain(&mut engine);
    assert_eq!(events.len(), 1);
    assert!(matches!(events[0], EngineEvent::PageClosed { page: closed, .. } if closed == page));
}

#[test]
fn shutdown_is_idempotent_and_blocks_work() {
    let mut engine = Engine::default();
    engine.shutdown();
    assert!(engine.is_shutdown());
    assert_eq!(engine.page_count(), 0);
    assert_eq!(engine.context_count(), 0);
    assert!(matches!(
        engine.create_context(ContextConfig::default()),
        Err(EngineError::Shutdown)
    ));
    engine.shutdown();
}

#[test]
fn event_urls_are_shared() {
    let mut engine = Engine::default();
    let context = engine.create_context(ContextConfig::default()).unwrap();
    let page = engine.create_page(context, PageConfig::default()).unwrap();
    engine.navigate(page, "about:blank").unwrap();
    let events = drain(&mut engine);

    let urls: Vec<&Arc<str>> = events
        .iter()
        .filter_map(|event| match event {
            EngineEvent::NavigationStarted { url, .. }
            | EngineEvent::NavigationCommitted { url, .. }
            | EngineEvent::NavigationFinished { url, .. } => Some(url),
            _ => None,
        })
        .collect();
    assert_eq!(urls.len(), 3);
    assert!(urls.windows(2).all(|pair| Arc::ptr_eq(pair[0], pair[1])));
}

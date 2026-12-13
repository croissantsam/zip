//! End-to-end tests for the public C ABI.

use std::ffi::{CStr, CString, c_char};
use std::ptr;
use zip_ffi::{
    ZipDocumentLifecycle, ZipEngine, ZipEvent, ZipEventKind, ZipPageState, ZipStatus,
    zip_engine_close_context, zip_engine_copy_page_url, zip_engine_create,
    zip_engine_create_context, zip_engine_create_page, zip_engine_destroy, zip_engine_last_error,
    zip_engine_navigate, zip_engine_page_state, zip_engine_poll_event, zip_engine_set_viewport,
};

fn empty_event() -> ZipEvent {
    ZipEvent {
        kind: ZipEventKind::None,
        lifecycle: ZipDocumentLifecycle::Empty,
        page_id: 0,
        navigation_id: 0,
        viewport_width: 0,
        viewport_height: 0,
    }
}

fn empty_state() -> ZipPageState {
    ZipPageState {
        lifecycle: ZipDocumentLifecycle::Empty,
        viewport_width: 0,
        viewport_height: 0,
        url_length: 0,
    }
}

#[test]
fn c_layout_matches_expected_sizes() {
    if std::mem::size_of::<usize>() == 8 {
        assert_eq!(std::mem::size_of::<ZipEvent>(), 32);
        assert_eq!(std::mem::size_of::<ZipPageState>(), 24);
    }
}

#[test]
fn navigates_and_reports_events_through_the_c_abi() {
    let engine: *mut ZipEngine = zip_engine_create();
    assert!(!engine.is_null());

    // SAFETY: The engine handle is live for the whole test, out pointers point
    // to valid stack storage, and URLs are NUL-terminated.
    unsafe {
        let mut context = 0;
        assert_eq!(
            zip_engine_create_context(engine, &mut context),
            ZipStatus::Ok
        );
        assert_ne!(context, 0);

        let mut page = 0;
        assert_eq!(
            zip_engine_create_page(engine, context, 800, 600, &mut page),
            ZipStatus::Ok
        );
        assert_ne!(page, 0);

        let url = CString::new("about:blank").unwrap();
        let mut navigation = 0;
        assert_eq!(
            zip_engine_navigate(engine, page, url.as_ptr(), &mut navigation),
            ZipStatus::Ok
        );
        assert_ne!(navigation, 0);

        let mut kinds = Vec::new();
        loop {
            let mut event = empty_event();
            assert_eq!(zip_engine_poll_event(engine, &mut event), ZipStatus::Ok);
            if event.kind == ZipEventKind::None {
                break;
            }
            kinds.push(event.kind);
        }
        assert_eq!(
            kinds,
            vec![
                ZipEventKind::PageCreated,
                ZipEventKind::NavigationStarted,
                ZipEventKind::LifecycleChanged,
                ZipEventKind::NavigationCommitted,
                ZipEventKind::LifecycleChanged,
                ZipEventKind::LifecycleChanged,
                ZipEventKind::NavigationFinished,
            ]
        );

        let mut state = empty_state();
        assert_eq!(
            zip_engine_page_state(engine, page, &mut state),
            ZipStatus::Ok
        );
        assert_eq!(state.lifecycle, ZipDocumentLifecycle::Complete);
        assert_eq!((state.viewport_width, state.viewport_height), (800, 600));
        assert_eq!(state.url_length, "about:blank".len());

        let mut length = 0;
        assert_eq!(
            zip_engine_copy_page_url(engine, page, ptr::null_mut(), 0, &mut length),
            ZipStatus::BufferTooSmall
        );
        assert_eq!(length, "about:blank".len());
        let mut buffer = [0 as c_char; 16];
        assert_eq!(
            zip_engine_copy_page_url(engine, page, buffer.as_mut_ptr(), buffer.len(), &mut length),
            ZipStatus::Ok
        );
        assert_eq!(
            CStr::from_ptr(buffer.as_ptr()).to_str().unwrap(),
            "about:blank"
        );

        assert_eq!(
            zip_engine_set_viewport(engine, page, 1024, 768),
            ZipStatus::Ok
        );
        let mut event = empty_event();
        assert_eq!(zip_engine_poll_event(engine, &mut event), ZipStatus::Ok);
        assert_eq!(event.kind, ZipEventKind::ViewportChanged);
        assert_eq!((event.viewport_width, event.viewport_height), (1024, 768));

        assert_eq!(zip_engine_close_context(engine, context), ZipStatus::Ok);
        assert_eq!(
            zip_engine_page_state(engine, page, &mut state),
            ZipStatus::UnknownPage
        );
    }

    // SAFETY: The handle is destroyed exactly once after all uses.
    unsafe { zip_engine_destroy(engine) };
}

#[test]
fn reports_status_codes_and_error_messages() {
    let engine = zip_engine_create();
    assert!(!engine.is_null());

    // SAFETY: Null is a documented valid input for every handle parameter, and
    // the engine handle stays live.
    unsafe {
        let mut context = 0;
        assert_eq!(
            zip_engine_create_context(ptr::null_mut(), &mut context),
            ZipStatus::NullPointer
        );
        assert_eq!(
            zip_engine_create_context(engine, ptr::null_mut()),
            ZipStatus::NullPointer
        );

        assert_eq!(
            zip_engine_create_context(engine, &mut context),
            ZipStatus::Ok
        );
        let mut page = 0;
        assert_eq!(
            zip_engine_create_page(engine, context, 640, 480, &mut page),
            ZipStatus::Ok
        );

        let unsupported = CString::new("https://example.test/").unwrap();
        let mut navigation = 0;
        assert_eq!(
            zip_engine_navigate(engine, page, unsupported.as_ptr(), &mut navigation),
            ZipStatus::UnsupportedScheme
        );
        let message = CStr::from_ptr(zip_engine_last_error(engine));
        assert!(message.to_str().unwrap().contains("unsupported URL scheme"));

        assert_eq!(
            zip_engine_navigate(engine, 999, unsupported.as_ptr(), &mut navigation),
            ZipStatus::UnknownPage
        );
        assert_eq!(
            zip_engine_create_page(engine, 0, 1, 1, &mut page),
            ZipStatus::InvalidArgument
        );
        assert_eq!(
            zip_engine_navigate(engine, page, ptr::null(), &mut navigation),
            ZipStatus::NullPointer
        );
    }

    // SAFETY: The handle is destroyed exactly once.
    unsafe { zip_engine_destroy(engine) };
}

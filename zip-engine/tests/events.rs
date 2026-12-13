//! Public event API tests: Event, CustomEvent, EventTarget and dispatch.

use zip_engine::{Page, ViewportSize};

fn page(html: &str) -> Page {
    Page::from_html(html, ViewportSize::default())
}

/// Runs `source` and returns its completion text.
fn run(page: &mut Page, source: &str) -> String {
    page.run_script(source)
        .expect("script runs")
        .completion
        .expect("a completion")
}

#[test]
fn the_event_constructor_exposes_the_event_interface() {
    let mut page = page("");
    let output = run(
        &mut page,
        r#"
        var no_new = '';
        try { Event('x'); } catch (error) { no_new = error.name; }
        var no_argument = '';
        try { new Event(); } catch (error) { no_argument = error.name; }
        var event = new Event('t', { bubbles: true, cancelable: true });
        var constants = [Event.NONE, Event.CAPTURING_PHASE, Event.AT_TARGET,
                         Event.BUBBLING_PHASE, Event.prototype.AT_TARGET,
                         event.BUBBLING_PHASE].join(',');
        var values = [event.type, event.bubbles, event.cancelable, event.composed,
                      event.target === null, event.currentTarget === null,
                      event.eventPhase, event.defaultPrevented, event.returnValue,
                      event.isTrusted, event.timeStamp > 0,
                      typeof event.initEvent, ('NONE' in event),
                      event.composedPath().length].join(',');
        [no_new, no_argument, constants, values].join('|')
        "#,
    );
    assert_eq!(
        output,
        "TypeError|TypeError|0,1,2,3,2,3|t,true,true,false,true,true,0,false,true,false,true,function,true,0"
    );
}

#[test]
fn dispatches_in_capture_target_and_bubble_order() {
    let mut page = page("<div id=outer><div id=inner></div></div>");
    let output = run(
        &mut page,
        r#"
        var outer = document.getElementById('outer');
        var inner = document.getElementById('inner');
        var log = [];
        function listener(name, owner) {
          return function (event) {
            log.push(name + ':' + event.eventPhase + ':' +
                     (event.target === inner) + ':' +
                     (event.currentTarget === owner) + ':' +
                     (event.composedPath().indexOf(document) >= 0));
          };
        }
        outer.addEventListener('go', listener('outer-capture', outer), true);
        inner.addEventListener('go', listener('inner-capture', inner), true);
        inner.addEventListener('go', listener('inner-bubble', inner), false);
        outer.addEventListener('go', listener('outer-bubble', outer), false);
        var result = inner.dispatchEvent(new Event('go', { bubbles: true }));
        [result, log.join('|')].join('#')
        "#,
    );
    assert_eq!(
        output,
        "true#outer-capture:1:true:true:true|inner-capture:2:true:true:true|\
inner-bubble:2:true:true:true|outer-bubble:3:true:true:true"
    );
}

#[test]
fn prevents_the_default_and_stops_propagation() {
    let mut page = page("<div id=outer><div id=inner></div></div>");
    let output = run(
        &mut page,
        r#"
        var outer = document.getElementById('outer');
        var inner = document.getElementById('inner');
        var log = [];
        outer.addEventListener('x', function () { log.push('outer'); });
        inner.addEventListener('x', function (event) {
          log.push('first');
          event.stopPropagation();
          log.push('resumed');
        });
        inner.addEventListener('x', function () { log.push('second'); });
        var stopped = inner.dispatchEvent(new Event('x', { bubbles: true }));

        var canceled = new Event('y', { cancelable: true });
        inner.addEventListener('y', function (event) {
          event.preventDefault();
          event.preventDefault();
        });
        var canceledResult = inner.dispatchEvent(canceled);

        var throughReturnValue = new Event('z', { cancelable: true });
        inner.addEventListener('z', function (event) { event.returnValue = false; });
        var returnValueResult = inner.dispatchEvent(throughReturnValue);

        var notCancelable = new Event('w');
        inner.addEventListener('w', function (event) {
          event.preventDefault();
          event.returnValue = false;
        });
        var notCancelableResult = inner.dispatchEvent(notCancelable);

        var immediate = document.createElement('i');
        var seen = [];
        immediate.addEventListener('v', function (event) {
          seen.push('first');
          event.stopImmediatePropagation();
        });
        immediate.addEventListener('v', function () { seen.push('second'); });
        immediate.dispatchEvent(new Event('v'));

        [log.join(','), stopped, canceled.defaultPrevented, canceledResult,
         throughReturnValue.defaultPrevented, returnValueResult,
         notCancelable.defaultPrevented, notCancelableResult,
         seen.join(',')].join('|')
        "#,
    );
    assert_eq!(
        output,
        "first,resumed,second|true|true|false|true|false|false|true|first"
    );
}

#[test]
fn supports_once_passive_and_object_listeners() {
    let mut page = page("");
    let output = run(
        &mut page,
        r#"
        var target = new EventTarget();
        var count = 0;
        function handler() { count++; }
        target.addEventListener('a', handler);
        target.addEventListener('a', handler);
        target.dispatchEvent(new Event('a'));
        var duplicateCount = count;

        target.addEventListener('a', handler, true);
        target.dispatchEvent(new Event('a'));
        var captureCount = count;

        var onceCount = 0;
        target.addEventListener('o', function () { onceCount++; }, { once: true });
        target.dispatchEvent(new Event('o'));
        target.dispatchEvent(new Event('o'));

        var prevented = null;
        var passiveTarget = new EventTarget();
        passiveTarget.addEventListener('p', function (event) {
          event.preventDefault();
          prevented = event.defaultPrevented;
        }, { passive: true });
        var passiveResult = passiveTarget.dispatchEvent(
          new Event('p', { cancelable: true }));

        var objectCalls = 0;
        var thisWasObject = false;
        var objectListener = {
          handleEvent: function (event) {
            objectCalls++;
            thisWasObject = this === objectListener;
          }
        };
        target.addEventListener('h', objectListener);
        target.addEventListener('h', null);
        target.dispatchEvent(new Event('h'));

        [duplicateCount, captureCount, onceCount, prevented, passiveResult,
         objectCalls, thisWasObject].join(',')
        "#,
    );
    assert_eq!(output, "1,3,1,false,true,1,true");
}

#[test]
fn a_capture_listener_at_the_target_runs_before_a_bubble_listener() {
    let mut page = page("");
    let output = run(
        &mut page,
        r#"
        var target = document.createElement('b');
        var log = [];
        target.addEventListener('x', function () { log.push(1); }, true);
        target.addEventListener('x', function () { log.push(2); }, false);
        target.addEventListener('x', function () { log.push(3); }, true);
        target.dispatchEvent(new Event('x'));
        log.join(',')
        "#,
    );
    assert_eq!(output, "1,3,2");
}

#[test]
fn listener_changes_during_a_dispatch_take_effect_on_the_next_target() {
    let mut page = page("<div id=outer><div id=middle><div id=inner></div></div></div>");
    let output = run(
        &mut page,
        r#"
        var outer = document.getElementById('outer');
        var middle = document.getElementById('middle');
        var inner = document.getElementById('inner');
        var log = [];
        function addedLate() { log.push('late'); }
        function removedEarly() { log.push('removed'); }
        outer.addEventListener('x', function () {
          log.push('outer');
          middle.addEventListener('x', addedLate, true);
          middle.removeEventListener('x', removedEarly, true);
        }, true);
        middle.addEventListener('x', removedEarly, true);
        inner.addEventListener('x', function () { log.push('inner'); });
        inner.dispatchEvent(new Event('x', { bubbles: true }));
        log.join(',')
        "#,
    );
    assert_eq!(output, "outer,late,inner");
}

#[test]
fn a_throwing_listener_does_not_stop_the_dispatch() {
    let mut page = page("");
    let output = run(
        &mut page,
        r#"
        var target = document.createElement('div');
        var log = [];
        target.addEventListener('x', function () { log.push('first'); throw new Error('bad'); });
        target.addEventListener('x', function () { log.push('second'); });
        var result = target.dispatchEvent(new Event('x'));
        [result, log.join(',')].join('|')
        "#,
    );
    assert_eq!(output, "true|first,second");
}

#[test]
fn custom_events_and_create_event_follow_the_dom_rules() {
    let mut page = page("");
    let output = run(
        &mut page,
        r#"
        var event = document.createEvent('Event');
        var uninitialized = '';
        try { document.dispatchEvent(event); } catch (error) { uninitialized = error.name; }

        event.initEvent('foo', true, false);
        var first = document.dispatchEvent(event);
        var state = [event.type, event.bubbles, event.cancelable,
                     event.defaultPrevented].join(',');

        var redispatch = '';
        document.addEventListener('foo', function () {
          try { document.dispatchEvent(event); } catch (error) { redispatch = error.name; }
        });
        document.dispatchEvent(event);

        var created = document.createEvent('CustomEvent');
        var missing = '';
        try { created.initCustomEvent(); } catch (error) { missing = error.name; }
        created.initCustomEvent('detail');

        var plain = new CustomEvent('plain');
        var withDetail = new CustomEvent('with', { detail: 7 });

        var unknown = '';
        try { document.createEvent('MouseEvent'); } catch (error) { unknown = error.name; }

        [uninitialized, first, state, redispatch, created.type, String(created.detail),
         String(plain.detail), withDetail.detail, missing, unknown].join('|')
        "#,
    );
    assert_eq!(
        output,
        "InvalidStateError|true|foo,true,false,false|InvalidStateError|detail|null|null|7|TypeError|NotSupportedError"
    );
}

#[test]
fn documents_and_elements_are_event_targets() {
    let mut page = page("<div id=box></div>");
    let output = run(
        &mut page,
        r#"
        var box = document.getElementById('box');
        var log = [];
        document.addEventListener('ping', function (event) {
          log.push('document:' + event.eventPhase + ':' + (event.target === box));
        });
        box.addEventListener('ping', function () {
          log.push('box');
        });
        new EventTarget();
        box.addEventListener('ping', function () {
          log.push('isTarget:' + (document instanceof EventTarget));
        });
        box.dispatchEvent(new Event('ping', { bubbles: true }));
        log.join('|')
        "#,
    );
    assert_eq!(output, "box|isTarget:true|document:3:true");
}

//! A small SMIL engine for SVG animation elements.
//!
//! It follows the timeline that `SVGSVGElement.setCurrentTime`,
//! `pauseAnimations` and `unpauseAnimations` drive and answers
//! `__zipSvgAnimatedValue(element, name)` with the animated value of the
//! active `<set>`, `<animate>`, `<animateTransform>` and `<animateMotion>`
//! elements. It also exposes the `SVGAnimationElement` timing methods and
//! dispatch of the `beginEvent`, `repeatEvent` and `endEvent` events.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the SMIL animation engine.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/smil/js/timeline-state.js")
}

/// The lazy registry key of the SMIL domain.
const LAZY_TRIGGER: &str = "zip:lazy:smil";

/// Installs the SMIL domain when an animation element enters the page.
///
/// The DOM bindings call this when they wrap, insert or replace an animation
/// element, so a listener added before the window load event already sees the
/// SMIL listener hooks.
pub(crate) fn ensure_lazy(scope: &mut PinScope<'_, '_>) {
    let Some(value) = crate::js_modules::lookup(scope, "__zipInstallSmilLazy") else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    let undefined = v8::undefined(scope);
    let _ = function.call(scope, undefined.into(), &[]);
}

/// The SMIL methods on `Element.prototype`.
///
/// A read of one of these properties installs the whole domain once, then
/// returns the real method.
const LAZY_GETTERS: &str = r#"(function (zipHost) {
  'use strict';
  var names = [
    'pauseAnimations', 'unpauseAnimations', 'animationsPaused',
    'getCurrentTime', 'setCurrentTime', 'beginElement', 'beginElementAt',
    'endElement', 'endElementAt', 'getStartTime', 'getSimpleDuration',
    'targetElement', 'getTargetElement'
  ];
  var proto = globalThis.Element && globalThis.Element.prototype;
  if (!proto || typeof proto !== 'object') return;
  for (var index = 0; index < names.length; index++) {
    (function (name) {
      var getter = function () {
        try { delete proto[name]; } catch (error) {}
        zipHost.__zipInstallSmilLazy();
        var descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (descriptor !== undefined) {
          if ('value' in descriptor) return descriptor.value;
          if (typeof descriptor.get === 'function') return descriptor.get.call(this);
        }
        return undefined;
      };
      try {
        Object.defineProperty(proto, name, {
          configurable: true,
          enumerable: true,
          get: getter,
        });
      } catch (error) {}
    })(names[index]);
  }
})"#;

/// A bootstrap ticker for the window load event.
///
/// The harness calls `windowState(globalThis).smilScheduleTicker` when the
/// document is complete. The bootstrap installs the SMIL domain only when the
/// document has an animation element, then runs the real ticker. Pages without
/// SMIL elements keep the domain unloaded.
const LAZY_TICKER: &str = r#"(function (zipHost) {
  var symbol = Symbol.for('zip.window.state');
  var state = globalThis[symbol];
  if (state === null || state === undefined || typeof state !== 'object') {
    state = {};
    try {
      Object.defineProperty(globalThis, symbol, {
        value: state, writable: true, configurable: true,
      });
    } catch (error) { return; }
  }
  function hasAnimation(document_) {
    if (!document_ || typeof document_.getElementsByTagName !== 'function') return false;
    var names = ['animate', 'set', 'animateMotion', 'animateTransform', 'animateColor'];
    for (var index = 0; index < names.length; index++) {
      var list = document_.getElementsByTagName(names[index]);
      if (list && list.length > 0) return true;
    }
    return false;
  }
  var bootstrap = function () {
    var ensure = zipHost.__zipInstallSmilLazy;
    if (typeof ensure !== 'function') return;
    if (!hasAnimation(globalThis.document)) return;
    ensure();
    var ticker = state.smilScheduleTicker;
    if (ticker !== bootstrap && typeof ticker === 'function') {
      try { ticker(); } catch (error) {}
    }
  };
  state.smilScheduleTicker = bootstrap;
})"#;

/// Registers the SMIL engine for lazy loading.
///
/// A read of one of the SMIL methods runs [`install`] the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &[LAZY_TRIGGER], install);
    crate::js_modules::set_function(scope, "__zipInstallSmilLazy", install_lazy_binding);
    crate::js_modules::run_with_host(scope, LAZY_GETTERS).ok_or_else(|| ScriptError {
        name: "Error".to_owned(),
        message: "cannot register the SMIL lazy getters".to_owned(),
    })?;
    crate::js_modules::run_with_host(scope, LAZY_TICKER).ok_or_else(|| ScriptError {
        name: "Error".to_owned(),
        message: "cannot register the SMIL lazy ticker".to_owned(),
    })
}

/// Runs the lazy SMIL installer from a prototype getter.
fn install_lazy_binding(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, LAZY_TRIGGER);
}

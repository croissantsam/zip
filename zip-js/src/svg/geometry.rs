//! The SVG geometry interface methods.
//!
//! This module installs the SVG geometry methods. It computes bounding boxes,
//! transformation matrices, path lengths and path data, and tests points
//! against fill and stroke geometry for the basic shapes and path data.

use crate::ScriptError;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// Installs the SVG geometry methods in the open realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/svg/geometry_metrics.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_shapes.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_layout/box-helpers.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_path.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_stroke.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_content/style-font.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_length.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_hit/fill.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_hit_stroke.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_ctm.js")?;
    crate::js_modules::run(scope, "src/svg/geometry_clip.js")?;
    crate::js_modules::run(scope, "src/svg/geometry.js")
}

/// The lazy registry key of the SVG geometry domain.
const LAZY_TRIGGER: &str = "zip:lazy:svgGeometry";

/// The prototype methods of the SVG geometry domain.
///
/// A read of one of these properties installs the whole domain once, then
/// returns the real method. A method the bindings already define (the
/// scrolling properties on `Element.prototype`) is left alone.
const LAZY_GETTERS: &str = r#"(function (zipHost) {
  'use strict';
  function lazyGetter(proto, name, conditional) {
    if (!proto || typeof proto !== 'object') return;
    var old = Object.getOwnPropertyDescriptor(proto, name);
    if (old !== undefined) {
      if (conditional) return;
    }
    var getter = function () {
      try { delete proto[name]; } catch (error) {}
      zipHost.__zipInstallSvgGeometryLazy();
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
  }
  function install(owner, names, conditional) {
    var constructor = globalThis[owner];
    var proto = constructor && constructor.prototype;
    if (!proto) return;
    for (var index = 0; index < names.length; index++) {
      lazyGetter(proto, names[index], conditional);
    }
  }
  install('Element', [
    'getBoundingClientRect', 'getClientRects', 'offsetParent',
    'offsetTop', 'offsetLeft', 'offsetWidth', 'offsetHeight',
    'clientWidth', 'clientHeight'
  ], false);
  install('Element', [
    'scrollTop', 'scrollLeft', 'scrollWidth', 'scrollHeight', 'scrollIntoView'
  ], true);
  install('Document', ['caretPositionFromPoint'], true);
  install('SVGSVGElement', [
    'checkIntersection', 'checkEnclosure', 'getIntersectionList'
  ], false);
  install('SVGGraphicsElement', ['getBBox', 'getCTM', 'getScreenCTM'], false);
  install('SVGGeometryElement', [
    'isPointInFill', 'isPointInStroke', 'getTotalLength', 'getPointAtLength'
  ], false);
  install('SVGPathElement', [
    'getPathData', 'setPathData', 'getPathSegmentAtLength'
  ], false);
  install('SVGTextContentElement', [
    'getNumberOfChars', 'getComputedTextLength', 'getSubStringLength',
    'getStartPositionOfChar', 'getEndPositionOfChar', 'getExtentOfChar',
    'getRotationOfChar', 'getCharNumAtPosition', 'selectSubString'
  ], false);
})"#;

/// Registers the SVG geometry methods for lazy loading.
///
/// A read of one of the prototype methods runs [`install`] the first time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &[LAZY_TRIGGER], install);
    crate::js_modules::set_function(scope, "__zipInstallSvgGeometryLazy", install_lazy_binding);
    crate::js_modules::run_with_host(scope, LAZY_GETTERS).ok_or_else(|| ScriptError {
        name: "Error".to_owned(),
        message: "cannot register the SVG geometry lazy getters".to_owned(),
    })
}

/// Runs the lazy SVG geometry installer from a prototype getter.
fn install_lazy_binding(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, LAZY_TRIGGER);
}

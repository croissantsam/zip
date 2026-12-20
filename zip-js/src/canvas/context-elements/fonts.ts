try {
  if (typeof globalThis.Image !== 'function' && typeof globalThis.document === 'object' &&
      globalThis.document !== null && typeof globalThis.document.createElement === 'function') {
    (globalThis as unknown as Record<string, unknown>).Image = function Image(width, height) {
      var element = globalThis.document.createElement('img');
      if (width !== undefined) element.setAttribute('width', String(width));
      if (height !== undefined) element.setAttribute('height', String(height));
      return element;
    };
  }
} catch (error) {
  // A document that refuses the constructor keeps its own.
}

try {
  // The canvas text metrics know the test fonts by family name, so a face
  // that loads is enough for a page to use them.
  if (typeof globalThis.FontFace !== 'function') {
    function FontFace(family, source, descriptors) {
      if (!(this instanceof FontFace)) {
        throw new TypeError("Failed to construct 'FontFace': use new");
      }
      this.family = String(family);
      this.style = 'normal';
      this.weight = 'normal';
      this.stretch = 'normal';
      this.unicodeRange = 'U+0-10FFFF';
      this.variant = 'normal';
      this.featureSettings = 'normal';
      this.variationSettings = 'normal';
      this.display = 'auto';
      this.ascentOverride = 'normal';
      this.descentOverride = 'normal';
      this.lineGapOverride = 'normal';
      if (descriptors !== undefined && descriptors !== null && typeof descriptors === 'object') {
        var names = ['style', 'weight', 'stretch', 'unicodeRange', 'variant',
          'featureSettings', 'variationSettings', 'display', 'ascentOverride',
          'descentOverride', 'lineGapOverride'];
        for (var index = 0; index < names.length; index++) {
          var value = descriptors[names[index]];
          if (value !== undefined) this[names[index]] = String(value);
        }
      }
      this.status = 'unloaded';
      var face = this;
      var loaded = null;
      Object.defineProperty(this, 'loaded', {
        get: function () {
          if (loaded === null) loaded = face.load();
          return loaded;
        },
        configurable: true
      });
      Object.defineProperty(this, '__zipSource', {
        value: source === undefined || source === null ? '' : source,
        writable: true, configurable: true, enumerable: false
      });
    }
    FontFace.prototype.load = function () {
      this.status = 'loaded';
      return Promise.resolve(this);
    };
    Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
      value: 'FontFace', configurable: true
    });
    Object.defineProperty(FontFace.prototype, 'loaded', {
      get: function () { return Promise.resolve(this); }, configurable: true
    });
    (globalThis as unknown as Record<string, unknown>).FontFace = FontFace;
  }
} catch (error) {
  // A document that refuses the constructor keeps its own.
}

try {
  if (typeof document === 'object' && document !== null && document.fonts === undefined) {
    (document as unknown as Record<string, unknown>).fonts = {
      status: 'loaded',
      ready: Promise.resolve(),
      check: function () { return true; },
      load: function () { return Promise.resolve([]); },
      add: function () {},
      delete: function () { return false; },
      clear: function () {},
      addEventListener: function () {},
      removeEventListener: function () {},
      dispatchEvent: function () { return true; }
    };
  }
} catch (error) {
  // A document that refuses the font set keeps its own.
}

})();

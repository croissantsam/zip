  // ----- The reflected properties of a document -----

  (globalThis as unknown as { __zipReflectDocument: unknown }).__zipReflectDocument = function (document: (Document & { __zipReflectDocument?: boolean }) | null | undefined) {
    if (document === null || typeof document !== 'object') return;
    if (document.__zipReflectDocument === true) return;
    Object.defineProperty(document!, '__zipReflectDocument', {value: true});
    function onRoot(idlName: string, attribute: string, spec: ReflectSpec | string): void {
      Object.defineProperty(document!, idlName, {
        configurable: true,
        enumerable: false,
        get: function () {
          var element = document!.documentElement;
          if (element === null || element === undefined) return '';
          return reflectRead(element, attribute, spec);
        },
        set: function (value: unknown) {
          var element = document!.documentElement;
          if (element === null || element === undefined) return;
          reflectWrite(element, attribute, spec, value);
        }
      });
    }
    function onBody(idlName: string, attribute: string): void {
      var spec = {t: 's0', a: attribute};
      Object.defineProperty(document!, idlName, {
        configurable: true,
        enumerable: false,
        get: function () {
          var body = document!.body;
          if (body === null || body === undefined) return '';
          return reflectRead(body, attribute, spec);
        },
        set: function (value: unknown) {
          var body = document!.body;
          if (body === null || body === undefined) return;
          reflectWrite(body, attribute, spec, value);
        }
      });
    }
    onRoot('dir', 'dir', {t: 'e', k: ['ltr', 'rtl', 'auto']});
    onBody('fgColor', 'text');
    onBody('linkColor', 'link');
    onBody('vlinkColor', 'vlink');
    onBody('alinkColor', 'alink');
    onBody('bgColor', 'bgcolor');
  };
})();

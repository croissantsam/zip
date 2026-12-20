(function () {
    'use strict';
    var document = globalThis.__zipProcessingDocument;
    var create = globalThis.__zipProcessingCreate;
    if (typeof create !== 'function') {
        return;
    }
    Object.defineProperty(document, 'createProcessingInstruction', {
        value: function (target, data) {
            var checked = globalThis.__zipValidateProcessingInstruction(target, data);
            return create.call(this, checked[0], checked[1]);
        },
        writable: true,
        configurable: true
    });
})();

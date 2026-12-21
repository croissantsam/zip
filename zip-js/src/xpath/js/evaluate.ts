  // ---- evaluation --------------------------------------------------------

  function stringOf(node: XNode): string {
    if (node.nodeType === 2) {
      var attribute = node.value === undefined ? node.nodeValue : node.value;
      return attribute === null || attribute === undefined ? '' : String(attribute);
    }
    if (node.nodeType === 3 || node.nodeType === 4 || node.nodeType === 7 || node.nodeType === 8) {
      return node.nodeValue === null || node.nodeValue === undefined ? '' : String(node.nodeValue);
    }
    var out = '';
    var walk = function (parent: XNode): void {
      var child = parent.firstChild;
      while (child !== null && child !== undefined) {
        if (child.nodeType === 3 || child.nodeType === 4) {
          out += child.nodeValue === null ? '' : String(child.nodeValue);
        } else if (child.nodeType === 1) {
          walk(child);
        }
        child = child.nextSibling;
      }
    };
    walk(node);
    return out;
  }

  function truthOf(value: XValue): boolean {
    if (value.k === 'nodes') {
      return value.items!.length > 0;
    }
    if (value.k === 'string') {
      return (value.v as string).length > 0;
    }
    if (value.k === 'number') {
      return value.v !== 0 && !isNaN(value.v as number);
    }
    return value.v as boolean;
  }

  function stringOfValue(value: XValue): string {
    if (value.k === 'nodes') {
      return value.items!.length === 0 ? '' : stringOf(value.items![0]!);
    }
    if (value.k === 'number') {
      return String(value.v);
    }
    if (value.k === 'boolean') {
      return value.v ? 'true' : 'false';
    }
    return value.v as string;
  }

  function nodesOf(value: XValue): XNode[] {
    if (value.k !== 'nodes') {
      throw typeError('the expression is not a node-set');
    }
    return value.items!;
  }

  function testNode(node: XNode, test: XTest, axis: string): boolean {
    if (test.k === 'any') {
      return axis === 'attribute' ? node.nodeType === 2 : node.nodeType === 1;
    }
    if (test.k === 'name') {
      if (axis === 'attribute') {
        return node.nodeType === 2 && node.localName === test.name;
      }
      return node.nodeType === 1 && node.localName === test.name;
    }
    switch (test.name) {
      case 'text':
        return node.nodeType === 3;
      case 'comment':
        return node.nodeType === 8;
      case 'processing-instruction':
        return node.nodeType === 7;
      case 'node':
        return true;
      default:
        return false;
    }
  }

  function axisNodes(node: XNode, axis: string): XNode[] {
    var out: XNode[] = [];
    var index: number;
    switch (axis) {
      case 'self':
        out.push(node);
        break;
      case 'child':
        return childrenOf(node);
      case 'attribute':
        return attributesOf(node);
      case 'parent': {
        var parent = parentOf(node);
        if (parent !== null) {
          out.push(parent);
        }
        break;
      }
      case 'ancestor': {
        var current = parentOf(node);
        while (current !== null) {
          out.push(current);
          current = parentOf(current);
        }
        break;
      }
      case 'ancestor-or-self': {
        out.push(node);
        var walk = parentOf(node);
        while (walk !== null) {
          out.push(walk);
          walk = parentOf(walk);
        }
        break;
      }
      case 'descendant': {
        var gather = function (parent: XNode): void {
          var child = parent.firstChild;
          while (child !== null && child !== undefined) {
            out.push(child);
            gather(child);
            child = child.nextSibling;
          }
        };
        gather(node);
        break;
      }
      case 'descendant-or-self': {
        out.push(node);
        var descend = function (parent: XNode): void {
          var child = parent.firstChild;
          while (child !== null && child !== undefined) {
            out.push(child);
            descend(child);
            child = child.nextSibling;
          }
        };
        descend(node);
        break;
      }
      case 'following-sibling': {
        var sibling = node.nextSibling;
        while (sibling !== null && sibling !== undefined) {
          out.push(sibling);
          sibling = sibling.nextSibling;
        }
        break;
      }
      case 'preceding-sibling': {
        var previous = node.previousSibling;
        while (previous !== null && previous !== undefined) {
          out.push(previous);
          previous = previous.previousSibling;
        }
        break;
      }
      case 'following':
      case 'preceding': {
        var all: XNode[] = axisNodes(rootOf(node), 'descendant-or-self');
        var position = all.indexOf(node);
        if (position < 0) {
          return out;
        }
        var self = node;
        for (index = 0; index < all.length; index += 1) {
          var candidate = all[index]!;
          var inside = candidate === self;
          var walkUp: XNode | null = candidate;
          while (!inside && walkUp !== null) {
            walkUp = parentOf(walkUp);
            inside = walkUp === self;
          }
          if (inside) {
            continue;
          }
          if (axis === 'following' && index > position) {
            out.push(candidate);
          }
          if (axis === 'preceding' && index < position) {
            out.push(candidate);
          }
        }
        break;
      }
      default:
        break;
    }
    return out;
  }

  function applyPredicates(nodes: XNode[], predicates: XAst[], context: XContext): XNode[] {
    var current = nodes;
    for (var outer = 0; outer < predicates.length; outer += 1) {
      var kept: XNode[] = [];
      var size = current.length;
      for (var index = 0; index < current.length; index += 1) {
        var value = evaluate(predicates[outer]!, {
          node: current[index]!,
          position: index + 1,
          size: size,
          document: context.document
        });
        if (value.k === 'number') {
          if (value.v === index + 1) {
            kept.push(current[index]!);
          }
        } else if (truthOf(value)) {
          kept.push(current[index]!);
        }
      }
      current = kept;
    }
    return current;
  }

  function idNodes(document: XNode | null | undefined, argument: unknown): XValue {
    if (document === null || document === undefined) {
      return nodeSet([]);
    }
    var wanted = String(argument).split(/\s+/);
    var set = new Set<string>();
    wanted.forEach(function (token: string) {
      if (token.length > 0) {
        set.add(token);
      }
    });
    if (set.size === 0) {
      return nodeSet([]);
    }
    var found: XNode[] = [];
    var walk = function (node: XNode): void {
      if (node.nodeType === 1) {
        var id = node.getAttribute ? node.getAttribute('id') : null;
        if (id !== null && set.has(id)) {
          found.push(node);
        }
      }
      var child = node.firstChild;
      while (child !== null && child !== undefined) {
        walk(child);
        child = child.nextSibling;
      }
    };
    walk(document);
    return nodeSet(found);
  }

  function numbersOf(value: XValue): number {
    if (value.k === 'number') {
      return value.v as number;
    }
    if (value.k === 'boolean') {
      return value.v ? 1 : 0;
    }
    return Number(stringOfValue(value));
  }

  function compareValues(op: string, left: XValue, right: XValue): XValue {
    if (op === '=' || op === '!=') {
      var equal: boolean;
      if (left.k === 'nodes' && right.k === 'nodes') {
        equal = false;
        for (var outer = 0; outer < left.items!.length && !equal; outer += 1) {
          for (var inner = 0; inner < right.items!.length; inner += 1) {
            if (stringOf(left.items![outer]!) === stringOf(right.items![inner]!)) {
              equal = true;
              break;
            }
          }
        }
      } else if (left.k === 'nodes' || right.k === 'nodes') {
        var nodes: XValue = left.k === 'nodes' ? left : right;
        var other: XValue = left.k === 'nodes' ? right : left;
        var wanted = stringOfValue(other);
        equal = false;
        for (var index = 0; index < nodes.items!.length; index += 1) {
          if (stringOf(nodes.items![index]!) === wanted) {
            equal = true;
            break;
          }
        }
      } else if (left.k === 'boolean' || right.k === 'boolean') {
        equal = truthOf(left) === truthOf(right);
      } else if (left.k === 'number' || right.k === 'number') {
        equal = numbersOf(left) === numbersOf(right);
      } else {
        equal = stringOfValue(left) === stringOfValue(right);
      }
      return {k: 'boolean', v: op === '=' ? equal : !equal};
    }
    var a = numbersOf(left);
    var b = numbersOf(right);
    switch (op) {
      case '<':
        return {k: 'boolean', v: a < b};
      case '>':
        return {k: 'boolean', v: a > b};
      case '<=':
        return {k: 'boolean', v: a <= b};
      default:
        return {k: 'boolean', v: a >= b};
    }
  }

  function callFunction(ast: XAst, context: XContext): XValue {
    var name = ast.name!;
    var args = ast.args!;
    var argument = function (index: number): XValue {
      return evaluate(args[index]!, context);
    };
    switch (name) {
      case 'last':
        return {k: 'number', v: context.size};
      case 'position':
        return {k: 'number', v: context.position};
      case 'count':
        return {k: 'number', v: nodesOf(argument(0)).length};
      case 'number':
        return {k: 'number', v: args.length === 0 ? Number(stringOf(context.node)) : numbersOf(argument(0))};
      case 'sum': {
        var total = 0;
        nodesOf(argument(0)).forEach(function (node: XNode) {
          total += Number(stringOf(node));
        });
        return {k: 'number', v: total};
      }
      case 'string':
        return {k: 'string', v: args.length === 0 ? stringOf(context.node) : stringOfValue(argument(0))};
      case 'concat': {
        var text = '';
        args.forEach(function (_: XAst, index: number) {
          text += stringOfValue(argument(index));
        });
        return {k: 'string', v: text};
      }
      case 'starts-with':
        return {k: 'boolean', v: stringOfValue(argument(0)).indexOf(stringOfValue(argument(1))) === 0};
      case 'contains':
        return {k: 'boolean', v: stringOfValue(argument(0)).indexOf(stringOfValue(argument(1))) >= 0};
      case 'substring-before': {
        var before = stringOfValue(argument(0));
        var mark = before.indexOf(stringOfValue(argument(1)));
        return {k: 'string', v: mark < 0 ? '' : before.slice(0, mark)};
      }
      case 'substring-after': {
        var after = stringOfValue(argument(0));
        var start = after.indexOf(stringOfValue(argument(1)));
        return {k: 'string', v: start < 0 ? '' : after.slice(start + stringOfValue(argument(1)).length)};
      }
      case 'normalize-space': {
        var source = args.length === 0 ? stringOf(context.node) : stringOfValue(argument(0));
        return {k: 'string', v: source.replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ')};
      }
      case 'not':
        return {k: 'boolean', v: !truthOf(argument(0))};
      case 'true':
        return {k: 'boolean', v: true};
      case 'false':
        return {k: 'boolean', v: false};
      case 'boolean':
        return {k: 'boolean', v: truthOf(argument(0))};
      case 'id':
        return idNodes(context.document, stringOfValue(argument(0)));
      case 'name':
      case 'local-name': {
        var nodes: XNode[] = args.length === 0 ? [context.node] : nodesOf(argument(0));
        if (nodes.length === 0) {
          return {k: 'string', v: ''};
        }
        var node = nodes[0]!;
        if (name === 'name') {
          return {k: 'string', v: node.nodeName === undefined ? '' : String(node.nodeName)};
        }
        if (node.nodeType === 1) {
          return {k: 'string', v: node.localName === null ? '' : String(node.localName)};
        }
        return {k: 'string', v: node.nodeName === undefined ? '' : String(node.nodeName)};
      }
      default:
        throw typeError('unsupported function ' + name);
    }
  }

  function applyStep(nodes: XNode[], step: XStep, context: XContext): XNode[] {
    var collected: XNode[] = [];
    for (var index = 0; index < nodes.length; index += 1) {
      var candidates = axisNodes(nodes[index]!, step.axis);
      var matched: XNode[] = [];
      for (var inner = 0; inner < candidates.length; inner += 1) {
        if (testNode(candidates[inner]!, step.test, step.axis)) {
          matched.push(candidates[inner]!);
        }
      }
      if (step.predicates.length > 0) {
        matched = applyPredicates(matched, step.predicates, context);
      }
      for (var kept = 0; kept < matched.length; kept += 1) {
        collected.push(matched[kept]!);
      }
    }
    return nodeSet(collected).items!;
  }

  function evaluate(ast: XAst, context: XContext): XValue {
    switch (ast.k) {
      case 'union': {
        var gathered: XNode[] = [];
        ast.parts!.forEach(function (part: XAst) {
          gathered = gathered.concat(nodesOf(evaluate(part, context)));
        });
        return nodeSet(gathered);
      }
      case 'path': {
        var current: XNode[];
        if (ast.absolute) {
          var root: XNode | null | undefined = context.document;
          if (root === null || root === undefined) {
            root = rootOf(context.node);
          }
          current = [root];
        } else if (ast.base !== null && ast.base !== undefined) {
          current = nodesOf(evaluate(ast.base, context));
        } else {
          current = [context.node];
        }
        for (var index = 0; index < ast.steps!.length; index += 1) {
          current = applyStep(current, ast.steps![index]!, context);
        }
        return {k: 'nodes', items: current};
      }
      case 'filter': {
        var nodes = nodesOf(evaluate(ast.expr!, context));
        return nodeSet(applyPredicates(nodes, ast.predicates!, context));
      }
      case 'call':
        return callFunction(ast, context);
      case 'string':
        return {k: 'string', v: ast.v as string};
      case 'number':
        return {k: 'number', v: ast.v as number};
      case 'or':
        return {k: 'boolean', v: truthOf(evaluate(ast.l!, context)) || truthOf(evaluate(ast.r!, context))};
      case 'and':
        return {k: 'boolean', v: truthOf(evaluate(ast.l!, context)) && truthOf(evaluate(ast.r!, context))};
      case 'compare':
        return compareValues(ast.op!, evaluate(ast.l!, context), evaluate(ast.r!, context));
      default:
        throw typeError('unsupported expression');
    }
  }


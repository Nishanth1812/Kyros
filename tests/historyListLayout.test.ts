import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

function parse(relativePath: string): ts.SourceFile {
  const source = readFileSync(resolve(process.cwd(), relativePath), 'utf8');
  return ts.createSourceFile(relativePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function findJsx(file: ts.SourceFile, tagName: string): Opening[] {
  const found: Opening[] = [];
  const visit = (node: ts.Node) => {
    let opening: Opening | null = null;
    if (
      ts.isJsxElement(node) &&
      ts.isIdentifier(node.openingElement.tagName) &&
      node.openingElement.tagName.text === tagName
    ) {
      opening = node.openingElement;
    } else if (
      ts.isJsxSelfClosingElement(node) &&
      ts.isIdentifier(node.tagName) &&
      node.tagName.text === tagName
    ) {
      opening = node;
    }
    if (opening) found.push(opening);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function attribute(file: ts.SourceFile, opening: Opening, name: string): string | undefined {
  const attr = opening.attributes.properties.find(
    (property): property is ts.JsxAttribute =>
      ts.isJsxAttribute(property) && property.name.text === name
  );
  if (!attr?.initializer) return undefined;
  if (ts.isJsxExpression(attr.initializer)) {
    return attr.initializer.expression?.getText(file);
  }
  return attr.initializer.getText(file);
}

function styleRules(file: ts.SourceFile): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText(file) === 'StyleSheet' &&
      node.expression.name.text === 'create' &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      for (const property of node.arguments[0].properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isObjectLiteralExpression(property.initializer)) {
          continue;
        }
        const entries = new Map<string, string>();
        for (const entry of property.initializer.properties) {
          if (ts.isPropertyAssignment(entry)) {
            entries.set(entry.name.getText(file), entry.initializer.getText(file));
          }
        }
        rules.set(property.name.getText(file), entries);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return rules;
}

// These source contracts check FlatList wiring; they do not emulate native layout.
const screen = parse('src/screens/HistoryScreen.tsx');
const list = parse('src/components/TransactionList.tsx');

describe('History FlatList source contract', () => {
  it('puts search, hashtags and filters in the scrolling list header', () => {
    const transactionLists = findJsx(screen, 'TransactionList');
    expect(transactionLists).toHaveLength(1);
    const props = transactionLists[0];

    expect(attribute(screen, props, 'header')).toBe('listHeader');
    expect(attribute(screen, props, 'emptyComponent')).toBe('noMatches');
    expect(attribute(screen, props, 'transactions')).toBe('visible');
    expect(attribute(screen, props, 'onEdit')).toBe('setEditing');
    expect(attribute(screen, props, 'onDelete')).toBe('handleDelete');
    expect(attribute(screen, props, 'onRefresh')).toContain('handleRefresh');

    // The filter controls must exist only once, inside the header element, so
    // they scroll with the rows rather than sitting above the list as siblings.
    let header: ts.VariableDeclaration | undefined;
    const findHeader = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.name.getText(screen) === 'listHeader') {
        header = node;
      }
      ts.forEachChild(node, findHeader);
    };
    findHeader(screen);
    expect(header?.initializer).toBeDefined();
    const headerText = header?.initializer?.getText(screen) ?? '';
    for (const control of ['TransactionFiltersBar', 'Filter by hashtag', 'Search transactions', 'Entries']) {
      expect(headerText).toContain(control);
    }
    expect(findJsx(screen, 'TransactionFiltersBar')).toHaveLength(1);
  });

  it('wires FlatList sizing and empty-state props', () => {
    const flatLists = findJsx(list, 'FlatList');
    expect(flatLists).toHaveLength(1);
    const props = flatLists[0];

    expect(attribute(list, props, 'style')).toBe('styles.list');
    expect(attribute(list, props, 'contentContainerStyle')).toBe('styles.content');
    expect(attribute(list, props, 'ListHeaderComponent')).toBe('header');
    expect(attribute(list, props, 'ListEmptyComponent')).toBe('emptyComponent');
    expect(attribute(list, props, 'refreshControl')).toBeDefined();

    const styles = styleRules(list);
    expect(styles.get('list')?.get('flex')).toBe('1');
    expect(styles.get('content')?.get('flexGrow')).toBe('1');
  });

  it('keeps loading, error and empty states outside the list', () => {
    expect(findJsx(screen, 'LoadingView')).toHaveLength(1);
    const errors = findJsx(screen, 'ErrorView');
    expect(errors).toHaveLength(1);
    expect(attribute(screen, errors[0], 'onRetry')).toContain('refresh()');
    const emptyStates = findJsx(screen, 'EmptyState');
    expect(emptyStates).toHaveLength(1);
    expect(attribute(screen, emptyStates[0], 'onAdd')).toContain("navigate('AddTransaction')");
  });
});

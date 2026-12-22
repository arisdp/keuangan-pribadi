import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORY_HIERARCHY,
  flattenCategoryHierarchy,
  resolveCategoryIdByName,
  resolveDisplayCategoryName,
  type CategoryNode,
} from '../categoryHierarchy';

test('resolveCategoryIdByName and resolveDisplayCategoryName preserve identity across category renames', () => {
  const firstLeaf = flattenCategoryHierarchy(DEFAULT_CATEGORY_HIERARCHY).find(
    (n) => n.type === 'item'
  );
  assert.ok(firstLeaf);

  const id = resolveCategoryIdByName(firstLeaf.name, DEFAULT_CATEGORY_HIERARCHY);
  assert.equal(id, firstLeaf.id);

  // Simulate user renaming the category node while keeping the same stable ID
  const renamedHierarchy: CategoryNode[] = structuredClone(DEFAULT_CATEGORY_HIERARCHY);
  const renameInTree = (nodes: CategoryNode[]) => {
    for (const n of nodes) {
      if (n.id === id) n.name = `${firstLeaf.name} (Baru)`;
      if (n.children) renameInTree(n.children);
    }
  };
  renameInTree(renamedHierarchy);

  assert.equal(
    resolveDisplayCategoryName(id, firstLeaf.name, renamedHierarchy),
    `${firstLeaf.name} (Baru)`
  );
  assert.equal(
    resolveDisplayCategoryName(undefined, 'Kategori Lama', renamedHierarchy),
    'Kategori Lama'
  );
});

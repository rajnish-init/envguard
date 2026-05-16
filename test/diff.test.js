import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiffParser } from '../src/diff.js';

function parse(text) {
  const files = [];
  const added = [];
  const p = createDiffParser({ onFile: (f) => files.push(f), onAdded: (f, t, n) => added.push([f, n, t]) });
  for (const line of text.split('\n')) p.push(line);
  return { files, added };
}

test('tracks file names and new line numbers across hunks', () => {
  const { files, added } = parse(`diff --git a/a.js b/a.js
--- a/a.js
+++ b/a.js
@@ -3 +3 @@
-old
+new
@@ -10,0 +11,2 @@
+x
+y
diff --git a/b.js b/b.js
new file mode 100644
--- /dev/null
+++ b/b.js
@@ -0,0 +1 @@
+first`);
  assert.deepEqual(files, ['a.js', 'b.js']);
  assert.deepEqual(added, [['a.js', 3, 'new'], ['a.js', 11, 'x'], ['a.js', 12, 'y'], ['b.js', 1, 'first']]);
});

test('deleted files produce no additions', () => {
  const { files, added } = parse(`--- a/gone.js
+++ /dev/null
@@ -1 +0,0 @@
-bye`);
  assert.deepEqual(files, []);
  assert.deepEqual(added, []);
});

test('reset() drops state between commits', () => {
  const added = [];
  const p = createDiffParser({ onAdded: (f, t) => added.push(t) });
  p.push('+++ b/a.js');
  p.push('@@ -0,0 +1,2 @@');
  p.push('+one');
  p.reset(); // next commit starts before the hunk finished (truncated output)
  p.push('+not content');
  assert.deepEqual(added, ['one']);
});

test('"\\ No newline at end of file" is not content', () => {
  const { added } = parse(`+++ b/a.txt
@@ -0,0 +1 @@
+last
\\ No newline at end of file`);
  assert.deepEqual(added.map((a) => a[2]), ['last']);
});

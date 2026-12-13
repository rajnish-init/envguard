/**
 * Incremental parser for `git diff -U0` / `git log -p -U0` output.
 * Calls onFile(path) for each file header and onAdded(path, text, lineNo) for
 * each added line. Deleted files (+++ /dev/null) are skipped.
 */
export function createDiffParser({ onFile = () => {}, onAdded = () => {} }) {
  let file = null;
  let lineNo = 0;
  let added = 0; // '+' lines still expected in the current hunk
  return {
    reset() {
      file = null;
      added = 0;
    },
    push(raw) {
      // Inside a hunk every '+' line is content, even one that looks like a header
      if (added > 0 && raw.startsWith('+')) {
        added--;
        if (file) onAdded(file, raw.slice(1), lineNo);
        lineNo++;
        return;
      }
      if (raw.startsWith('+++ ')) {
        file = diffPath(raw.slice(4));
        if (file) onFile(file);
        return;
      }
      if (raw.startsWith('@@')) {
        // @@ -a,b +c,d @@  (d defaults to 1 when omitted)
        const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(raw);
        lineNo = m ? Number(m[1]) : 0;
        added = m ? (m[2] === undefined ? 1 : Number(m[2])) : 0;
      }
    },
  };
}

/** Path from a '+++ ' header: b/path, "b/quoted\tpath", or /dev/null (deleted). */
export function diffPath(p) {
  if (p.startsWith('"')) p = unquoteC(p);
  return p.startsWith('b/') ? p.slice(2) : null;
}

// git C-quotes paths with special bytes: "caf\303\251" -> café
function unquoteC(q) {
  const bytes = [];
  const esc = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
  for (let i = 1; i < q.length - 1; i++) {
    if (q[i] !== '\\') {
      bytes.push(...Buffer.from(q[i]));
    } else if (/[0-7]/.test(q[i + 1])) {
      bytes.push(parseInt(q.slice(i + 1, i + 4), 8));
      i += 3;
    } else {
      bytes.push(esc[q[i + 1]] ?? q.charCodeAt(i + 1));
      i++;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

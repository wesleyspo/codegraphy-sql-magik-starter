import { splitLines } from "./paths.mjs";
import { fileName, isMagikFile, isOracleLike, isSqlFile } from "./paths.mjs";

function ensureTrailingNewline(text) {
  return text.endsWith("\n") ? text : `${text}\n`;
}

function fixMagikSource(content, findings) {
  let lines = splitLines(content.replace(/\n$/, ""));
  const codes = new Set(findings.filter((item) => item.autoFixable).map((item) => item.code));

  if (codes.has("MAGIK_MISSING_DOLLAR")) {
    const next = [];
    for (let i = 0; i < lines.length; i += 1) {
      next.push(lines[i]);
      const trimmed = lines[i].trim();
      const needs =
        /^_package\b/.test(trimmed) ||
        /^_endmethod\b/.test(trimmed) ||
        /^_endproc\b/.test(trimmed) ||
        /^_endblock\b/.test(trimmed) ||
        (/^_global\b/.test(trimmed) && !trimmed.includes("_proc") && !trimmed.endsWith(",")) ||
        (/^(def_slotted_exemplar|def_mixin)\b/.test(trimmed) && trimmed.includes(")")) ||
        /\.define_(shared_constant|shared_variable|slot_access|property|pseudo_slot)\(.*\)\s*$/.test(trimmed);
      if (!needs) continue;
      let cursor = i + 1;
      while (cursor < lines.length && lines[cursor].trim() === "") cursor += 1;
      if (lines[cursor]?.trim() !== "$") next.push("$");
    }
    lines = next;
  }

  if (codes.has("MAGIK_UNCLOSED_METHOD") || codes.has("MAGIK_UNCLOSED_PROC") || codes.has("MAGIK_UNCLOSED_BLOCK")) {
    const text = lines.join("\n");
    const methodOpen = (text.match(/\b_method\b/g) ?? []).length;
    const methodClose = (text.match(/\b_endmethod\b/g) ?? []).length;
    const procOpen = (text.match(/\b_proc\b/g) ?? []).length;
    const procClose = (text.match(/\b_endproc\b/g) ?? []).length;
    const blockOpen = (text.match(/\b_block\b/g) ?? []).length;
    const blockClose = (text.match(/\b_endblock\b/g) ?? []).length;
    const insertCloser = (closer) => {
      while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
      if (lines[lines.length - 1]?.trim() === "$") lines.pop();
      lines.push(closer);
      lines.push("$");
    };
    if (methodOpen === methodClose + 1) insertCloser("_endmethod");
    if (procOpen === procClose + 1) insertCloser("_endproc");
    if (blockOpen === blockClose + 1) insertCloser("_endblock");
  }

  return ensureTrailingNewline(lines.join("\n"));
}

function fixModuleDef(content, findings) {
  let lines = splitLines(content.replace(/\n$/, ""));
  const codes = new Set(findings.filter((item) => item.autoFixable).map((item) => item.code));
  if (codes.has("MAGIK_DUPLICATE_REQUIRES")) {
    const seen = new Set();
    let inList = false;
    lines = lines.filter((line) => {
      const trimmed = line.trim();
      if (trimmed === "requires" || trimmed === "modules") {
        inList = true;
        seen.clear();
        return true;
      }
      if (inList && ["description", "language", "end"].includes(trimmed)) {
        inList = false;
        return true;
      }
      if (inList && trimmed && !trimmed.startsWith("#")) {
        if (seen.has(trimmed)) return false;
        seen.add(trimmed);
      }
      return true;
    });
  }
  if (codes.has("MAGIK_MODULE_MISSING_END") && !lines.some((line) => line.trim() === "end")) {
    lines.push("end");
  }
  return ensureTrailingNewline(lines.join("\n"));
}

function insertMissingSqlEnds(content) {
  const lines = splitLines(content.replace(/\n$/, ""));
  const output = [];
  let openRoutine = null;

  const routineStart = /(?:^|\s)(PROCEDURE|FUNCTION)\s+([A-Za-z0-9_]+)/i;
  const packageStart = /^\s*(PACKAGE\s+BODY|PACKAGE|TYPE\s+BODY)\b/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const start = line.match(routineStart);
    if (start && openRoutine) {
      output.push(`  END ${openRoutine};`);
      openRoutine = start[2];
      output.push(line);
      continue;
    }
    if (start) {
      openRoutine = start[2];
      output.push(line);
      continue;
    }
    if (/^\s*END(\s+[A-Za-z0-9_]+)?\s*;/i.test(line)) {
      openRoutine = null;
    }
    if (packageStart.test(line)) {
      openRoutine = null;
    }
    output.push(line);
  }

  if (openRoutine) {
    output.push(`END ${openRoutine};`);
  } else {
    const text = output.join("\n");
    const beginCount = (text.match(/\bBEGIN\b/gi) ?? []).length;
    const endCount = (text.match(/\bEND\b/gi) ?? []).length;
    if (beginCount > endCount) {
      output.push("END;");
    }
  }

  return ensureTrailingNewline(output.join("\n"));
}

function fixSqlSource(filePath, content, findings, dialect) {
  let next = content;
  const codes = new Set(findings.filter((item) => item.autoFixable).map((item) => item.code));
  if (codes.has("SQL_UNCLOSED_BEGIN")) {
    next = insertMissingSqlEnds(next);
  }
  if (codes.has("SQL_MISSING_SLASH") && isOracleLike(filePath, dialect)) {
    const trimmed = next.replace(/\s+$/, "");
    if (!trimmed.endsWith("/")) next = `${trimmed}\n/\n`;
  }
  return ensureTrailingNewline(next);
}

export function applySafeFixes(filePath, content, findings, parsed) {
  const autoFixable = findings.filter((item) => item.autoFixable);
  if (autoFixable.length === 0) {
    return { content, changed: false, applied: [] };
  }

  let next = content;
  const name = fileName(filePath);
  if (isMagikFile(filePath) && (name === "module.def" || name === "product.def")) {
    next = fixModuleDef(content, findings);
  } else if (isMagikFile(filePath)) {
    next = fixMagikSource(content, findings);
  } else if (isSqlFile(filePath)) {
    next = fixSqlSource(filePath, content, findings, parsed?.dialect);
  }

  return {
    content: next,
    changed: next !== content && next !== ensureTrailingNewline(content),
    applied: autoFixable.map((item) => item.code),
  };
}

export function unifiedDiff(filePath, before, after) {
  if (before === after) return "";
  const left = splitLines(before.replace(/\n$/, ""));
  const right = splitLines(after.replace(/\n$/, ""));
  const lines = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const max = Math.max(left.length, right.length);
  let i = 0;
  while (i < max) {
    if (left[i] === right[i]) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < max && left[i] !== right[i]) i += 1;
    lines.push(`@@ -${start + 1},${i - start} +${start + 1},${i - start} @@`);
    for (let j = start; j < i; j += 1) {
      if (left[j] !== undefined) lines.push(`-${left[j]}`);
      if (right[j] !== undefined) lines.push(`+${right[j]}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

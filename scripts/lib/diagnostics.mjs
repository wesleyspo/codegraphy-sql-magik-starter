import { existsSync } from "node:fs";
import path from "node:path";
import { parseSourceFile } from "./analyze.mjs";
import { fileName, isMagikFile, isOracleLike, isSqlFile, splitLines } from "./paths.mjs";

function diagnostic(file, line, severity, code, message, advice, extra = {}) {
  return {
    file,
    line,
    severity,
    code,
    message,
    advice,
    autoFixable: extra.autoFixable ?? false,
    manualReviewRequired: extra.manualReviewRequired ?? !(extra.autoFixable ?? false),
    ...extra,
  };
}

function stripSqlStringsAndComments(content) {
  let result = "";
  let i = 0;
  let line = 1;
  const issues = [];
  while (i < content.length) {
    const ch = content[i];
    const next = content[i + 1];
    if (ch === "\n") {
      line += 1;
      result += ch;
      i += 1;
      continue;
    }
    if (ch === "-" && next === "-") {
      while (i < content.length && content[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const startLine = line;
      i += 2;
      let closed = false;
      while (i < content.length) {
        if (content[i] === "\n") line += 1;
        if (content[i] === "*" && content[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) {
        issues.push({ line: startLine, kind: "comment" });
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      i += 1;
      let closed = false;
      while (i < content.length) {
        if (content[i] === "\n") line += 1;
        if (content[i] === quote) {
          if (content[i + 1] === quote) {
            i += 2;
            continue;
          }
          i += 1;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) issues.push({ line: startLine, kind: "string" });
      continue;
    }
    result += ch;
    i += 1;
  }
  return { text: result, issues };
}

function parenBalance(text) {
  let balance = 0;
  for (const ch of text) {
    if (ch === "(") balance += 1;
    if (ch === ")") balance -= 1;
  }
  return balance;
}

function magikStatementNeedsDollar(statement) {
  const trimmed = statement.trim();
  if (!trimmed || trimmed === "$" || trimmed.startsWith("#") || trimmed.startsWith("##")) return false;
  if (parenBalance(trimmed) !== 0) return false;
  return (
    /^_package\b/.test(trimmed) ||
    /^_endmethod\b/.test(trimmed) ||
    /^_endproc\b/.test(trimmed) ||
    /^_endblock\b/.test(trimmed) ||
    (/^_global\b/.test(trimmed) && !/\b_proc\b/.test(trimmed)) ||
    /^(def_slotted_exemplar|def_mixin|def_indexed_exemplar)\b/.test(trimmed) ||
    /\.define_(shared_constant|shared_variable|slot_access|pseudo_slot|property)\b/.test(trimmed)
  );
}

function diagnoseMagik(relativePath, content, parsed) {
  const lines = splitLines(content);
  const findings = [];
  const name = fileName(relativePath);

  if (name === "module.def" || name === "product.def") {
    const meaningful = lines.map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
    if (meaningful.length === 0 || !/^[A-Za-z0-9_./-]+\s+\d+/.test(meaningful[0])) {
      findings.push(
        diagnostic(
          relativePath,
          1,
          "error",
          "MAGIK_MALFORMED_HEADER",
          `${name} is missing a '<name> <version>' header`,
          "Start the file with a module or product name and integer version.",
          { manualReviewRequired: true },
        ),
      );
    }
    if (!meaningful.some((line) => line === "end")) {
      findings.push(
        diagnostic(
          relativePath,
          lines.length,
          "error",
          "MAGIK_MODULE_MISSING_END",
          `${name} is missing the closing 'end'`,
          "Append a final 'end' line.",
          { autoFixable: true },
        ),
      );
    }
    const requires = [];
    let inRequires = false;
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed === "requires" || trimmed === "modules") {
        inRequires = true;
        return;
      }
      if (inRequires && (trimmed === "end" || /^[a-z_]+$/.test(trimmed) && !trimmed.includes(" ") && !/^[A-Za-z0-9_]+$/.test(trimmed))) {
        inRequires = trimmed !== "end" ? false : false;
      }
      if (inRequires) {
        if (!trimmed || trimmed.startsWith("#")) return;
        if (["description", "language", "requires", "modules", "end"].includes(trimmed)) {
          inRequires = trimmed === "requires" || trimmed === "modules";
          return;
        }
        if (requires.includes(trimmed)) {
          findings.push(
            diagnostic(
              relativePath,
              index + 1,
              "warning",
              "MAGIK_DUPLICATE_REQUIRES",
              `Duplicate ${name === "product.def" ? "modules" : "requires"} entry '${trimmed}'`,
              "Keep a single occurrence of each module name.",
              { autoFixable: true },
            ),
          );
        }
        requires.push(trimmed);
      }
    });
    return findings;
  }

  if (name === "load_list.txt") return findings;

  let methodDepth = 0;
  let procDepth = 0;
  let blockDepth = 0;
  let lastMethodLine = 1;
  let lastProcLine = 1;
  let lastBlockLine = 1;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    const lineNo = index + 1;
    if (/\b_method\b/.test(trimmed) && !/\b_endmethod\b/.test(trimmed)) {
      methodDepth += 1;
      lastMethodLine = lineNo;
    }
    if (/\b_proc\b/.test(trimmed) && !/\b_endproc\b/.test(trimmed)) {
      procDepth += 1;
      lastProcLine = lineNo;
    }
    if (/\b_block\b/.test(trimmed) && !/\b_endblock\b/.test(trimmed)) {
      blockDepth += 1;
      lastBlockLine = lineNo;
    }
    if (/\b_endmethod\b/.test(trimmed)) methodDepth = Math.max(0, methodDepth - 1);
    if (/\b_endproc\b/.test(trimmed)) procDepth = Math.max(0, procDepth - 1);
    if (/\b_endblock\b/.test(trimmed)) blockDepth = Math.max(0, blockDepth - 1);

    const topLevel = methodDepth === 0 && procDepth === 0 && blockDepth === 0;
    if (
      topLevel &&
      (magikStatementNeedsDollar(trimmed) ||
        /^(def_slotted_exemplar|def_mixin|def_indexed_exemplar)\b/.test(trimmed) ||
        /\.define_pseudo_slot\b/.test(trimmed))
    ) {
      let statement = trimmed;
      let endIndex = index;
      while (parenBalance(statement) > 0 && endIndex + 1 < lines.length) {
        endIndex += 1;
        statement += `\n${lines[endIndex].trim()}`;
      }
      index = endIndex;
      if (!magikStatementNeedsDollar(statement)) continue;
      let cursor = endIndex + 1;
      while (cursor < lines.length && lines[cursor].trim() === "") cursor += 1;
      const next = lines[cursor]?.trim();
      if (next !== "$") {
        findings.push(
          diagnostic(
            relativePath,
            lineNo,
            "warning",
            "MAGIK_MISSING_DOLLAR",
            `Missing Magik '$' terminator after: ${trimmed}`,
            "Insert a '$' line after this statement.",
            { autoFixable: true },
          ),
        );
      }
    }
  }

  if (methodDepth > 0) {
    findings.push(
      diagnostic(
        relativePath,
        lastMethodLine,
        "error",
        "MAGIK_UNCLOSED_METHOD",
        "Unclosed _method block",
        "Add the matching _endmethod when the method body is otherwise complete.",
        { autoFixable: true },
      ),
    );
  }
  if (procDepth > 0) {
    findings.push(
      diagnostic(
        relativePath,
        lastProcLine,
        "error",
        "MAGIK_UNCLOSED_PROC",
        "Unclosed _proc block",
        "Add the matching _endproc when the procedure body is otherwise complete.",
        { autoFixable: true },
      ),
    );
  }
  if (blockDepth > 0) {
    findings.push(
      diagnostic(
        relativePath,
        lastBlockLine,
        "error",
        "MAGIK_UNCLOSED_BLOCK",
        "Unclosed _block",
        "Add the matching _endblock.",
        { autoFixable: true },
      ),
    );
  }

  const metrics = parsed?.confidence?.metrics ?? {};
  if ((metrics.syntaxAnomalies ?? 0) > 0 && findings.every((item) => item.code !== "MAGIK_UNCLOSED_METHOD")) {
    findings.push(
      diagnostic(
        relativePath,
        1,
        "error",
        "MAGIK_SYNTAX_ANOMALY",
        `Magik plugin reported ${metrics.syntaxAnomalies} syntax anomalies`,
        "Review the file; mid-file corruption is not auto-fixed.",
        { manualReviewRequired: true },
      ),
    );
  }

  if (content.length > 0 && !content.endsWith("\n") && /[A-Za-z0-9_(]$/.test(content.trim())) {
    findings.push(
      diagnostic(
        relativePath,
        lines.length,
        "error",
        "TRUNCATED_FILE",
        "File appears truncated",
        "Restore the missing source; truncated files are not auto-fixed.",
        { manualReviewRequired: true },
      ),
    );
  }

  return findings;
}

function diagnoseSql(relativePath, content, parsed, filePath) {
  const findings = [];
  const lines = splitLines(content);
  const scan = stripSqlStringsAndComments(content);

  for (const issue of scan.issues) {
    findings.push(
      diagnostic(
        relativePath,
        issue.line,
        "error",
        issue.kind === "string" ? "SQL_UNMATCHED_QUOTE" : "SQL_UNMATCHED_COMMENT",
        issue.kind === "string" ? "Unmatched string literal" : "Unmatched block comment",
        "Close the string or comment manually; automatic repair would guess intent.",
        { manualReviewRequired: true },
      ),
    );
  }

  for (const anomaly of parsed?.syntaxAnomalies ?? []) {
    const unclosed = /unclosed|truncated|partial/i.test(anomaly.message);
    findings.push(
      diagnostic(
        relativePath,
        anomaly.line,
        "error",
        unclosed ? "SQL_UNCLOSED_BEGIN" : "SQL_SYNTAX_ANOMALY",
        anomaly.message,
        unclosed
          ? "Close the routine with END; when the missing terminator is unambiguous."
          : "Review the statement around this line.",
        { autoFixable: unclosed },
      ),
    );
  }

  const dialect = parsed?.dialect;
  if (isOracleLike(filePath ?? relativePath, dialect)) {
    const last = [...lines].reverse().find((line) => line.trim() !== "");
    const hasPlsql = /\b(CREATE\s+OR\s+REPLACE|BEGIN|PACKAGE|PROCEDURE|FUNCTION|TRIGGER|TYPE)\b/i.test(content);
    if (hasPlsql && last && last.trim() !== "/") {
      findings.push(
        diagnostic(
          relativePath,
          lines.length,
          "warning",
          "SQL_MISSING_SLASH",
          "Oracle PL/SQL block is missing a trailing '/' terminator",
          "Append a standalone '/' line after the final END.",
          { autoFixable: true },
        ),
      );
    }
  }

  const includeRegex = /^\s*@@([^\s]+)\s*$|^\s*@([A-Za-z0-9_./-]+\.(?:sql|pks|pkb|prc|fnc|trg|pls))\s*$/;
  lines.forEach((line, index) => {
    const match = line.match(includeRegex);
    if (!match) return;
    const target = match[1] || match[2];
    const baseDir = path.dirname(filePath ?? relativePath);
    const candidates = [path.resolve(baseDir, target), path.resolve(baseDir, `${target}.sql`)];
    if (!candidates.some((candidate) => existsSync(candidate))) {
      findings.push(
        diagnostic(
          relativePath,
          index + 1,
          "error",
          "SQL_MISSING_INCLUDE",
          `SQL*Plus include target not found: ${target}`,
          "Restore the included script or correct the path.",
          { manualReviewRequired: true },
        ),
      );
    }
  });

  if (content.length > 0 && !/[;\n/]\s*$/.test(content) && /\b(SELECT|UPDATE|INSERT|CREATE|BEGIN)\b/i.test(content)) {
    findings.push(
      diagnostic(
        relativePath,
        lines.length,
        "error",
        "TRUNCATED_FILE",
        "SQL file appears truncated",
        "Restore the missing source; truncated files are not auto-fixed.",
        { manualReviewRequired: true },
      ),
    );
  }

  return findings;
}

export async function diagnoseFile(filePath, content, relativePath = filePath) {
  const parsed = await parseSourceFile(filePath, content);
  const findings = [];
  if (isSqlFile(filePath)) findings.push(...diagnoseSql(relativePath, content, parsed, filePath));
  if (isMagikFile(filePath)) findings.push(...diagnoseMagik(relativePath, content, parsed));
  return { parsed, findings };
}

export async function diagnoseTarget(targetPath, analyze) {
  const analysis = await analyze(targetPath);
  const files = [];
  for (const file of analysis.files) {
    const { findings } = await diagnoseFile(file.filePath, file.content, file.relativePath);
    files.push({
      path: file.relativePath,
      plugin: file.plugin,
      score: file.confidence.score,
      level: file.confidence.level,
      anomalies: file.syntaxAnomalies,
      findings,
    });
  }
  return {
    target: analysis.root,
    files,
    findingCount: files.reduce((sum, file) => sum + file.findings.length, 0),
  };
}

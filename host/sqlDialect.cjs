function splitSql(sql) {
  const parts = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (quote) {
      current += ch;
      if (ch === quote && sql[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function rewriteFunction(sql, name, wrap) {
  const needle = `${name}(`;
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const at = sql.indexOf(needle, i);
    if (at < 0) {
      out += sql.slice(i);
      break;
    }
    out += sql.slice(i, at);
    let depth = 1;
    let j = at + needle.length;
    while (j < sql.length && depth > 0) {
      const ch = sql[j];
      if (ch === "'" || ch === '"') {
        const mark = ch;
        j += 1;
        while (j < sql.length) {
          if (sql[j] === '\\') {
            j += 2;
            continue;
          }
          if (sql[j] === mark) {
            j += 1;
            break;
          }
          j += 1;
        }
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      j += 1;
    }
    const inner = sql.slice(at + needle.length, j - 1);
    out += wrap(inner);
    i = j;
  }
  return out;
}

function translateStatement(sql) {
  let text = String(sql || '').trim();
  text = text.replace(/\bBEGIN\s+IMMEDIATE\b/gi, 'START TRANSACTION');
  text = text.replace(/\bBEGIN\s+TRANSACTION\b/gi, 'START TRANSACTION');
  text = text.replace(/^\s*BEGIN\s*$/i, 'START TRANSACTION');
  text = text.replace(/\bINSERT\s+OR\s+IGNORE\b/gi, 'INSERT IGNORE');
  text = text.replace(/\bINSERT\s+OR\s+REPLACE\b/gi, 'REPLACE');
  text = text.replace(
    /DROP\s+TABLE\s+IF\s+EXISTS\s+temp\.([A-Za-z0-9_]+)/gi,
    'DROP TEMPORARY TABLE IF EXISTS $1',
  );
  text = text.replace(/\bCREATE\s+TEMP\s+TABLE\b/gi, 'CREATE TEMPORARY TABLE');
  text = text.replace(/\bTEXT\s+PRIMARY\s+KEY\b/gi, 'VARCHAR(768) PRIMARY KEY');
  text = text.replace(
    /\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi,
    'BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY',
  );
  text = text.replace(/\bCREATE\s+(UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\b/gi, 'CREATE $1INDEX');
  text = text.replace(
    /\bON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\b/gi,
    'ON DUPLICATE KEY UPDATE',
  );
  text = text.replace(/\bexcluded\.([A-Za-z_][A-Za-z0-9_]*)/g, 'VALUES($1)');
  text = rewriteFunction(
    text,
    'json_each',
    (inner) =>
      `JSON_TABLE(IF(JSON_VALID(${inner}), ${inner}, '[]'), '$[*]' COLUMNS (value JSON PATH '$'))`,
  );
  text = text.replaceAll('json_valid(', 'JSON_VALID(');
  text = rewriteFunction(
    text,
    'json_extract',
    (inner) => `JSON_UNQUOTE(JSON_EXTRACT(${inner}))`,
  );
  if (/^CREATE\s+(TEMPORARY\s+)?TABLE\b/i.test(text) && !/\bENGINE\s*=/i.test(text)) {
    text += ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  }
  return text;
}

function pragmaTable(sql) {
  const match = /^\s*PRAGMA\s+table_info\s*\(\s*([A-Za-z0-9_]+)\s*\)\s*$/i.exec(String(sql || ''));
  return match ? match[1] : null;
}

function isPragma(sql) {
  return /^\s*PRAGMA\b/i.test(String(sql || ''));
}

module.exports = {
  isPragma,
  pragmaTable,
  splitSql,
  translateStatement,
};

export function checkBuildTypePolicy(ts, content, filename) {
  const source = ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true)
  const failures = []
  function visit(node) {
    if (ts.isPropertyAssignment(node)) {
      const name = ts.isComputedPropertyName(node.name) ? node.name.expression : node.name
      const value = ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined
      if (value === "ignoreBuildErrors" && node.initializer.kind !== ts.SyntaxKind.FalseKeyword) {
        failures.push(`${filename}: build must not bypass type errors`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return failures
}

export function findAddedComments(ts, filename, content, lines) {
  const source = ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true)
  const comments = new Map()
  function visit(node) {
    for (const range of [
      ...(ts.getLeadingCommentRanges(content, node.getFullStart()) ?? []),
      ...(ts.getTrailingCommentRanges(content, node.end) ?? []),
    ]) {
      comments.set(range.pos, range)
    }
    for (const child of node.getChildren(source)) {
      visit(child)
    }
  }
  visit(source)
  const failures = []
  for (const range of comments.values()) {
    const start = source.getLineAndCharacterOfPosition(range.pos).line + 1
    const end = source.getLineAndCharacterOfPosition(range.end).line + 1
    for (let number = start; number <= end; number++) {
      if (lines.has(number)) {
        failures.push(`${filename}:${number}: new code comments are forbidden`)
        break
      }
    }
  }
  return failures
}

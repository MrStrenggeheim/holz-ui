"""Index authored opening tags and mark their locations for the static renderer."""
from html.parser import HTMLParser
import json
import re
import sys

VOID = set("area base br col embed hr img input link meta param source track wbr".split())


class Source(HTMLParser):
    def __init__(self, html, marker):
        super().__init__()
        self.marker = marker
        self.rows = []
        self.stack = []
        self.edits = []
        self.starts = [0] + [match.end() for match in re.finditer("\n", html)] if marker else []

    def handle_starttag(self, tag, pairs):
        line, col = self.getpos()
        attrs = {name: value or "" for name, value in reversed(pairs)}
        row = dict(tag=tag, attrs=attrs, line=line, text="")
        self.rows.append(row)
        if self.marker:
            offset = self.starts[line - 1] + col + len(re.match(r"<[^\s/>]+", self.get_starttag_text())[0])
            self.edits.append((offset, ' %s="%d"' % (self.marker, line)))
        if tag not in VOID:
            self.stack.append(row)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i]["tag"] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if self.stack and self.stack[-1]["tag"] not in ("script", "style"):
            for row in self.stack:
                row["text"] += data[:max(0, 150 - len(row["text"]))]


html = sys.stdin.buffer.read().decode("utf-8-sig")
source = Source(html, sys.argv[1])
source.feed(html)
source.close()
result = dict(rows=source.rows)
if source.marker:
    chunks = []
    start = 0
    for offset, insertion in source.edits:
        chunks.extend((html[start:offset], insertion))
        start = offset
    chunks.append(html[start:])
    result["html"] = "".join(chunks)
json.dump(result, sys.stdout)

"""A tiny document model rendered to Markdown or to a standalone HTML page.
Every piece of text is escaped for its target format, so data from models can't break the layout."""

import html
from dataclasses import dataclass, field


@dataclass
class Doc:
    title: str
    blocks: list[tuple] = field(default_factory=list)

    def h2(self, text: str) -> "Doc":
        self.blocks.append(("h2", text))
        return self

    def p(self, text: str) -> "Doc":
        self.blocks.append(("p", text))
        return self

    def note(self, text: str) -> "Doc":
        self.blocks.append(("note", text))
        return self

    def ul(self, items: list[str]) -> "Doc":
        if items:
            self.blocks.append(("ul", items))
        return self

    def table(self, headers: list[str], rows: list[list]) -> "Doc":
        self.blocks.append(("table", headers, [["—" if v is None else str(v) for v in r] for r in rows]))
        return self

    def kv(self, pairs: list[tuple[str, object]]) -> "Doc":
        return self.table(["", ""], [[k, v] for k, v in pairs])

    def lead(self, text: str) -> "Doc":
        """A short plain-language intro under a heading: what this section shows."""
        self.blocks.append(("lead", text))
        return self

    def summary(self, title: str, items: list[str]) -> "Doc":
        """The highlighted box at the top: the findings in plain words."""
        if items:
            self.blocks.append(("summary", title, items))
        return self

    def claims(self, does: list[str], does_not: list[str]) -> "Doc":
        """What the numbers in this report support, and what they don't."""
        self.blocks.append(("claims", does, does_not))
        return self

    def meter(
        self, label: str, value: float | None, lo: float | None, hi: float | None, note: str = ""
    ) -> "Doc":
        """A 0–100% bar with the point estimate and its 95% interval."""
        self.blocks.append(("meter", label, value, lo, hi, note))
        return self

    def case(
        self, heading: str, verdict: str, fields: list[tuple[str, str]], verdicts: list[tuple[str, str, str]]
    ) -> "Doc":
        """One example case: the texts involved and each criterion's verdict with the judge's reason."""
        self.blocks.append(("case", heading, verdict, fields, verdicts))
        return self

    def terms(self, items: list[tuple[str, str]]) -> "Doc":
        """A glossary: term and plain explanation."""
        self.blocks.append(("terms", items))
        return self

    # ---------- renderers ----------

    def markdown(self) -> str:
        out = [f"# {_md_inline(self.title)}", ""]
        for b in self.blocks:
            kind = b[0]
            if kind == "h2":
                out += [f"## {_md_inline(b[1])}", ""]
            elif kind == "p":
                out += [_md_inline(b[1]), ""]
            elif kind == "note":
                out += [f"> {_md_inline(b[1])}", ""]
            elif kind == "ul":
                out += [f"- {_md_inline(i)}" for i in b[1]] + [""]
            elif kind == "lead":
                out += [f"*{_md_inline(b[1])}*", ""]
            elif kind == "summary":
                out += [f"> **{_md_inline(b[1])}**", ">"] + [f"> - {_md_inline(i)}" for i in b[2]] + [""]
            elif kind == "claims":
                out += ["**What this report shows**", ""] + [f"- {_md_inline(i)}" for i in b[1]] + [""]
                out += ["**What it does not show**", ""] + [f"- {_md_inline(i)}" for i in b[2]] + [""]
            elif kind == "meter":
                _, label, v, lo, hi, note = b
                rng = f" (95% CI {pct(lo)}–{pct(hi)})" if lo is not None and hi is not None else ""
                out += [
                    f"**{_md_inline(label)}:** {pct(v)}{rng}" + (f" — {_md_inline(note)}" if note else ""),
                    "",
                ]
            elif kind == "case":
                _, heading, verdict, fields, verdicts = b
                out += [f"### {_md_inline(heading)} — {verdict.upper()}", ""]
                for label, text in fields:
                    out += [f"**{_md_inline(label)}**", "", _md_quote(text), ""]
                for crit, v, why in verdicts:
                    out += [f"- **{_md_inline(crit)}: {v}**" + (f" — {_md_inline(why)}" if why else "")]
                out.append("")
            elif kind == "terms":
                out += [f"- **{_md_inline(t)}**: {_md_inline(m)}" for t, m in b[1]] + [""]
            elif kind == "table":
                headers, rows = b[1], b[2]
                out.append("| " + " | ".join(_md_cell(h) for h in headers) + " |")
                out.append("|" + "---|" * len(headers))
                out += ["| " + " | ".join(_md_cell(c) for c in r) + " |" for r in rows]
                out.append("")
        return "\n".join(out).rstrip() + "\n"

    def html(self) -> str:
        e = html.escape
        body = [f'<header><p class="brand">JudgeTrust report</p><h1>{e(self.title)}</h1></header>']
        heads = [b[1] for b in self.blocks if b[0] == "h2"]
        if len(heads) > 3:
            body.append(
                '<nav class="toc" aria-label="Contents"><strong>Contents</strong><ol>'
                + "".join(f'<li><a href="#s{i}">{e(h)}</a></li>' for i, h in enumerate(heads))
                + "</ol></nav>"
            )
        hi_ = 0
        for b in self.blocks:
            kind = b[0]
            if kind == "h2":
                body.append(f'<h2 id="s{hi_}">{e(b[1])}</h2>')
                hi_ += 1
            elif kind == "lead":
                body.append(f'<p class="lead">{e(b[1])}</p>')
            elif kind == "summary":
                body.append(
                    f'<section class="summary"><h2 class="plain">{e(b[1])}</h2><ul>'
                    + "".join(f"<li>{e(i)}</li>" for i in b[2])
                    + "</ul></section>"
                )
            elif kind == "claims":
                body.append(
                    '<div class="claims"><div><h3>What this report shows</h3><ul>'
                    + "".join(f"<li>{e(i)}</li>" for i in b[1])
                    + '</ul></div><div class="not"><h3>What it does not show</h3><ul>'
                    + "".join(f"<li>{e(i)}</li>" for i in b[2])
                    + "</ul></div></div>"
                )
            elif kind == "meter":
                body.append(_meter_html(*b[1:]))
            elif kind == "case":
                _, heading, verdict, fields, verdicts = b
                parts = [
                    f'<article class="case"><h3>{e(heading)} <span class="pill {e(verdict)}">{e(verdict)}</span></h3>'
                ]
                for label, text in fields:
                    parts.append(f'<p class="label">{e(label)}</p><div class="text">{e(text)}</div>')
                if verdicts:
                    parts.append('<ul class="verdicts">')
                    for crit, v, why in verdicts:
                        parts.append(
                            f'<li><span class="pill {e(v)}">{e(v)}</span> <strong>{e(crit)}</strong>'
                            + (f'<br><span class="why">“{e(why)}”</span>' if why else "")
                            + "</li>"
                        )
                    parts.append("</ul>")
                parts.append("</article>")
                body.append("".join(parts))
            elif kind == "terms":
                body.append(
                    '<dl class="terms">'
                    + "".join(f"<dt>{e(t)}</dt><dd>{e(m)}</dd>" for t, m in b[1])
                    + "</dl>"
                )
            elif kind == "p":
                body.append(f"<p>{e(b[1])}</p>")
            elif kind == "note":
                body.append(f'<p class="note">{e(b[1])}</p>')
            elif kind == "ul":
                body.append("<ul>" + "".join(f"<li>{e(i)}</li>" for i in b[1]) + "</ul>")
            elif kind == "table":
                headers, rows = b[1], b[2]
                head = (
                    ""
                    if not any(headers)
                    else "<thead><tr>" + "".join(f"<th>{e(h)}</th>" for h in headers) + "</tr></thead>"
                )
                rows_html = "".join("<tr>" + "".join(f"<td>{e(c)}</td>" for c in r) + "</tr>" for r in rows)
                body.append(f"<table>{head}<tbody>{rows_html}</tbody></table>")
        return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(self.title)}</title>
<style>
:root{{--fg:#16161d;--muted:#5d5d6e;--line:#e4e4ec;--soft:#f6f6fa;--accent:#5b4be0;--ok:#17603c;--bad:#a02e3e;--warn:#86400e}}
*{{box-sizing:border-box}}
body{{font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:880px;margin:0 auto;padding:40px 24px 80px;color:var(--fg)}}
header{{border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:8px}}
.brand{{margin:0;color:var(--accent);font-size:13px;font-weight:600;letter-spacing:.02em}}
h1{{font-size:30px;line-height:1.2;margin:6px 0 0;font-weight:600}}
h2{{font-size:20px;margin:40px 0 8px;padding-top:8px}} h3{{font-size:16px;margin:0 0 8px}}
p{{margin:8px 0}} .lead{{color:var(--muted);margin-top:0}}
a{{color:var(--accent)}}
.toc{{background:var(--soft);border-radius:12px;padding:12px 18px;margin:20px 0;font-size:14px}}
.toc ol{{margin:6px 0 0;padding-left:20px;columns:2}}
.summary{{background:#f1efff;border:1px solid #d9d3ff;border-radius:14px;padding:6px 20px 10px;margin:20px 0}}
.summary h2.plain{{margin:12px 0 4px;font-size:18px}} .summary li{{margin:6px 0}}
.claims{{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}}
.claims>div{{border:1px solid var(--line);border-radius:12px;padding:12px 16px}} .claims .not{{background:var(--soft)}}
.claims ul{{margin:0;padding-left:18px;font-size:14px}} .claims li{{margin:4px 0}}
table{{border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:14px}}
th,td{{border-bottom:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}} th{{background:var(--soft);font-weight:600}}
.note{{background:#fff8e6;border-left:3px solid #e0a400;padding:8px 12px;border-radius:0 8px 8px 0;font-size:14px}}
.meter{{margin:14px 0}} .meter .top{{display:flex;justify-content:space-between;font-size:14px}} .meter .top b{{font-size:22px}}
.meter svg{{width:100%;height:22px;display:block;margin-top:4px}} .meter .sub{{font-size:13px;color:var(--muted)}}
.case{{border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin:14px 0;page-break-inside:avoid}}
.case .label{{margin:10px 0 2px;font-size:12px;color:var(--muted);font-weight:600}}
.case .text{{background:var(--soft);border-radius:8px;padding:8px 10px;white-space:pre-wrap;font-size:14px;max-height:none}}
.verdicts{{list-style:none;padding:0;margin:10px 0 0}} .verdicts li{{margin:6px 0;font-size:14px}} .why{{color:var(--muted)}}
.pill{{display:inline-block;border-radius:99px;padding:1px 9px;font-size:12px;font-weight:600;text-transform:capitalize;background:var(--soft);color:var(--muted);vertical-align:1px}}
.pill.pass{{background:#e3f4ea;color:var(--ok)}} .pill.fail{{background:#fbe5e8;color:var(--bad)}} .pill.indeterminate,.pill.error{{background:#fdf0e2;color:var(--warn)}}
.terms dt{{font-weight:600;margin-top:10px}} .terms dd{{margin:2px 0 0;color:var(--muted)}}
@media (max-width:640px){{.claims{{grid-template-columns:1fr}} .toc ol{{columns:1}}}}
@page{{size:A4;margin:16mm 14mm 18mm}}
@page{{@bottom-left{{content:"{_css_str(self.title[:90])}";font:9pt system-ui,sans-serif;color:#5d5d6e}}
  @bottom-right{{content:"Page " counter(page) " of " counter(pages);font:9pt system-ui,sans-serif;color:#5d5d6e}}}}
@media print{{
  body{{padding:0;max-width:none;font-size:11pt}} a{{color:inherit;text-decoration:none}}
  *{{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  h1{{font-size:22pt}} h2,h2+.lead,h3{{break-after:avoid;page-break-after:avoid}} h2{{font-size:15pt}}
  .toc ol{{columns:2}} tr,.meter,.claims>div,.summary,.note{{break-inside:avoid;page-break-inside:avoid}}
  thead{{display:table-header-group}} .case .text{{max-height:none}}
}}
</style></head><body>
{chr(10).join(body)}
</body></html>
"""


def _css_str(text: str) -> str:
    """Text for a CSS string: anything but letters, digits and spaces becomes a CSS escape,
    so quotes, backslashes and "</style>" can't break out of it. The space after each escape ends it
    (CSS swallows one space there), so real spaces survive."""
    return "".join(c if c.isalnum() and c.isascii() or c == " " else f"\\{ord(c):06x} " for c in text)


def _md_quote(text: str) -> str:
    return "\n".join("> " + _md_inline(line) for line in (text or "(empty)").splitlines() or ["(empty)"])


def _meter_html(label: str, v: float | None, lo: float | None, hi: float | None, note: str) -> str:
    e = html.escape
    if v is None:
        return f'<div class="meter"><div class="top"><span>{e(label)}</span><b>—</b></div><p class="sub">{e(note or "No decided cases yet.")}</p></div>'
    band = ""
    if lo is not None and hi is not None:
        band = f'<rect x="{lo * 100:.2f}%" y="7" width="{max(0.5, (hi - lo) * 100):.2f}%" height="8" rx="4" fill="#5b4be0" fill-opacity=".28"/>'
    rng = f"95% interval {pct(lo)}–{pct(hi)}. " if lo is not None and hi is not None else ""
    return (
        f'<div class="meter"><div class="top"><span>{e(label)}</span><b>{pct(v)}</b></div>'
        f'<svg role="img" aria-label="{e(label)}: {pct(v)}"><rect x="0" y="9" width="100%" height="4" rx="2" fill="#e4e4ec"/>{band}'
        f'<circle cx="{v * 100:.2f}%" cy="11" r="6" fill="#5b4be0"/></svg>'
        f'<p class="sub">{e(rng + (note or ""))}</p></div>'
    )


def _md_inline(s: str) -> str:
    return str(s).replace("\r", " ").replace("\n", " ")


def _md_cell(s: str) -> str:
    return _md_inline(s).replace("|", "\\|")


def pct(x: float | None, digits: int = 1) -> str:
    return "—" if x is None else f"{x * 100:.{digits}f}%"


def ci(c: list[float] | None) -> str:
    return "—" if not c else f"{pct(c[0])}–{pct(c[1])}"

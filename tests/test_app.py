from app import create_app


def client():
    return create_app().test_client()


def test_index_loads_engine_as_module():
    r = client().get("/")
    assert r.status_code == 200
    assert b'type="module"' in r.data
    for name in (b"assessment_cap_pct", b"insurance_inflation", b"hoa_inflation",
                 b"state_income_tax", b"other_itemized", b"pmi_removal"):
        assert b'name="' + name + b'"' in r.data


def test_scripts_served_as_javascript():
    c = client()
    for f in ("engine.js", "tax.js", "app.js", "state.js", "loan.js", "loan-ui.js", "charts.js",
              "outcomes.js", "scenarios.js", "scenarios-ui.js", "report.js"):
        r = c.get(f"/static/js/{f}")
        assert r.status_code == 200
        assert r.mimetype == "text/javascript"


def test_old_api_removed():
    assert client().post("/api/calculate", json={}).status_code in (404, 405)


def test_form_fields_match_engine_inputs():
    import re
    from pathlib import Path
    root = Path(__file__).resolve().parents[1] / "app"
    html = (root / "templates/index.html").read_text(encoding="utf-8")
    engine = (root / "static/js/engine.js").read_text(encoding="utf-8")
    form = set(re.findall(r'name="([a-z_]+)"', html)) - {"description", "viewport"}
    inputs = set(re.findall(r"^  ([a-z_]+):\s+(?:num|int|choice)\(", engine, re.M))
    assert form == inputs - {"start_year"}


def test_page_has_both_steps_and_editor():
    r = client().get("/")
    for marker in (b'id="startView"', b'id="analysisView"', b'id="editor"', b'id="btnAnalyze"',
                   b'id="btnRecalc"', b'id="btnReset"', b'id="chips"', b'role="tablist"'):
        assert marker in r.data
    for tab in (b"overview", b"networth", b"costs", b"loan", b"taxes", b"years", b"scenarios"):
        assert b'id="panel-' + tab + b'"' in r.data


def test_every_id_used_in_scripts_exists():
    import re
    from pathlib import Path
    root = Path(__file__).resolve().parents[1] / "app"
    js = "".join(p.read_text(encoding="utf-8") for p in (root / "static/js").glob("*.js"))
    html = (root / "templates/index.html").read_text(encoding="utf-8")
    ids = set(re.findall(r"\$\('([A-Za-z0-9_]+)'\)", js))
    ids |= {i for _, i in re.findall(r"SLIDERS|(\[')(lbl_[a-z]+)'", js) if i}
    missing = [i for i in ids if f'id="{i}"' not in html]
    assert not missing, missing


def test_loan_analyzer_present():
    r = client().get("/")
    for marker in (b'id="schedTable"', b'id="loanOptions"', b'id="compareTable"', b'id="refiYear"',
                   b'id="chartCompare"', b'id="loanFocus"', b'data-ipview="month"'):
        assert marker in r.data


def test_charts_vendored_not_cdn():
    c = client()
    r = c.get("/")
    assert b"cdn.jsdelivr" not in r.data and b"chart.umd" not in r.data
    assert b"vendor/echarts/echarts.common.min.js" in r.data
    v = c.get("/static/vendor/echarts/echarts.common.min.js")
    assert v.status_code == 200 and v.mimetype == "text/javascript"
    for marker in (b'id="fFrom"', b'id="yearReadout"', b'id="yearPanel"', b'id="liveToggle"',
                   b'id="chartGap"', b'id="chartSensitivity"', b'data-fview="month"'):
        assert marker in r.data


def test_text_is_gzipped_when_accepted():
    import gzip
    c = client()
    r = c.get("/static/vendor/echarts/echarts.common.min.js", headers={"Accept-Encoding": "gzip, br"})
    assert r.headers.get("Content-Encoding") == "gzip"
    assert len(r.data) < 300_000
    assert gzip.decompress(r.data).startswith(b"\n/*")
    plain = c.get("/static/vendor/echarts/echarts.common.min.js")
    assert "Content-Encoding" not in plain.headers
    assert c.get("/", headers={"Accept-Encoding": "gzip"}).headers.get("Content-Encoding") == "gzip"


def test_static_files_revalidate():
    r = client().get("/static/js/app.js")
    cc = r.headers.get("Cache-Control", "")
    assert "max-age=0" in cc or "no-cache" in cc


def test_scenarios_report_and_range_present():
    r = client().get("/")
    for marker in (b'id="saveForm"', b'id="scenarioList"', b'id="cmpA"', b'id="cmpB"', b'id="chartScenarios"',
                   b'id="chartRange"', b'id="sdHome"', b'id="btnExportPDF"', b'id="btnCopyLink"', b'id="report"'):
        assert marker in r.data


def test_form_starting_values_match_engine_defaults():
    import re
    from pathlib import Path
    root = Path(__file__).resolve().parents[1] / "app"
    html = (root / "templates/index.html").read_text(encoding="utf-8")
    engine = (root / "static/js/engine.js").read_text(encoding="utf-8")
    defaults = {k: float(v) for k, v in re.findall(r"^  ([a-z_]+):\s+(?:num|int)\(([\d.]+),", engine, re.M)}
    inputs = re.findall(r"<input[^>]*>", html)
    checked = 0
    for tag in inputs:
        name = re.search(r'name="([a-z_]+)"', tag)
        value = re.search(r'value="([^"]*)"', tag)
        if name and value and name.group(1) in defaults:
            assert float(value.group(1)) == defaults[name.group(1)], name.group(1)
            checked += 1
    assert checked >= 20

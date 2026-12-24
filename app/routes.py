from flask import Blueprint, render_template

bp = Blueprint("main", __name__)


@bp.route("/")
def index():
    # All calculation runs in the browser (static/js/engine.js).
    return render_template("index.html")

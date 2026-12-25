import gzip
import mimetypes

from flask import Flask, request

# ES modules must be served as JavaScript; some Windows setups map .js to text/plain.
mimetypes.add_type("text/javascript", ".js")

COMPRESSIBLE = {"text/html", "text/css", "text/javascript", "application/json", "image/svg+xml"}
_gzip_cache = {}  # static path -> (etag, compressed bytes)


def _gzip(response):
    """Gzip text responses when the browser accepts it (the vendored chart library is 715 KB raw)."""
    if (response.status_code != 200 or response.mimetype not in COMPRESSIBLE
            or "gzip" not in request.headers.get("Accept-Encoding", "")
            or "Content-Encoding" in response.headers):
        return response
    response.direct_passthrough = False
    key = (request.path, response.get_etag()[0]) if request.path.startswith("/static/") else None
    if key and key in _gzip_cache:
        body = _gzip_cache[key]
    else:
        data = response.get_data()
        if len(data) < 1024:
            return response
        body = gzip.compress(data, compresslevel=6)
        if key:
            _gzip_cache[key] = body
    response.set_data(body)
    response.headers["Content-Encoding"] = "gzip"
    response.headers["Content-Length"] = str(len(body))
    response.vary.add("Accept-Encoding")
    return response


def create_app():
    app = Flask(__name__)
    # Revalidate static files on every load (cheap 304s) so a deploy never mixes old and new modules.
    app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

    from .routes import bp
    app.register_blueprint(bp)
    app.after_request(_gzip)

    return app

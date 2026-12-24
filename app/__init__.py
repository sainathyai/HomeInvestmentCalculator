import mimetypes

from flask import Flask

# ES modules must be served as JavaScript; some Windows setups map .js to text/plain.
mimetypes.add_type("text/javascript", ".js")


def create_app():
    app = Flask(__name__)

    from .routes import bp
    app.register_blueprint(bp)

    return app

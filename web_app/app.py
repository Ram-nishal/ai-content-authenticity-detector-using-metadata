import io
import os
import sys

import joblib
import pandas as pd
from flask import Flask, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(BASE_DIR, "metadata_extraction"))

from extract_metadata import extract_metadata  # noqa: E402
from feature_engineering import metadata_to_features  # noqa: E402

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024  # 16 MB max upload

MODEL_PATH = os.path.join(BASE_DIR, "results", "model.pkl")
model = joblib.load(MODEL_PATH)


def analyze_image_bytes(raw_bytes):
    """Run metadata extraction, feature engineering, and model inference."""
    metadata = extract_metadata(io.BytesIO(raw_bytes))
    features = metadata_to_features(metadata, label=0)

    df = pd.DataFrame([features]).drop(columns=["label"])
    df = df.apply(pd.to_numeric, errors="coerce").fillna(0)

    pred = int(model.predict(df)[0])
    probs = model.predict_proba(df)[0]
    prob_ai = float(probs[1]) if len(probs) > 1 else float(pred)
    confidence = prob_ai if pred == 1 else (1.0 - prob_ai)

    return {
        "prediction": "AI Generated" if pred == 1 else "Real Image",
        "is_ai": pred == 1,
        "confidence": round(confidence * 100, 1),
        "prob_ai": round(prob_ai * 100, 1),
        "metadata": metadata,
        "features": {k: v for k, v in features.items() if k != "label"},
    }


@app.route("/", methods=["GET", "POST"])
def index():
    result = None
    error = None

    if request.method == "POST":
        file = request.files.get("image")
        if not file or not file.filename:
            error = "Please select an image file to analyze."
        else:
            try:
                result = analyze_image_bytes(file.read())
                result["filename"] = file.filename
            except Exception as exc:
                error = f"Could not process image: {exc}"

    return render_template("index.html", result=result, error=error)


@app.route("/api/analyze", methods=["POST"])
def api_analyze():
    file = request.files.get("image")
    if not file or not file.filename:
        return jsonify({"error": "No image file provided"}), 400
    try:
        result = analyze_image_bytes(file.read())
        result["filename"] = file.filename
        return jsonify(result)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)

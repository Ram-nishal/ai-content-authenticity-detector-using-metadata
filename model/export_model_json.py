"""Export trained scikit-learn RandomForestClassifier to compact JSON for browser inference."""

import json
import os
import joblib

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_PATH = os.path.join(BASE_DIR, "results", "model.pkl")
OUTPUT_PATH = os.path.join(BASE_DIR, "docs", "model.json")


def serialize_tree(estimator):
    """Serialize a single DecisionTreeClassifier into a compact node list."""
    tree = estimator.tree_
    nodes = []
    for i in range(tree.node_count):
        feature = int(tree.feature[i])
        threshold = round(float(tree.threshold[i]), 6)
        left = int(tree.children_left[i])
        right = int(tree.children_right[i])
        if feature == -2:  # Leaf node
            counts = tree.value[i][0]
            total = float(counts.sum()) or 1.0
            prob_ai = round(float(counts[1] / total), 6) if len(counts) > 1 else 0.0
            nodes.append([-1, 0, -1, -1, prob_ai])
        else:
            nodes.append([feature, threshold, left, right])
    return nodes


def main():
    model = joblib.load(MODEL_PATH)
    payload = {
        "model_type": "RandomForestClassifier",
        "n_estimators": len(model.estimators_),
        "features": list(model.feature_names_in_),
        "classes": [int(c) for c in model.classes_],
        "trees": [serialize_tree(est) for est in model.estimators_],
    }

    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    size_kb = os.path.getsize(OUTPUT_PATH) / 1024
    print(f"Exported {len(payload['trees'])} trees to {OUTPUT_PATH} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()

# Inference-only and deterministic execution constraint

This application is a deterministic business workflow system. It does not require a machine-learning model for lead management, pricing, FX conversion, pipeline state, data migration or reporting.

The repository must not add or execute gradient descent, backpropagation, model training, retraining, fine-tuning, optimizer updates or model-weight mutation. No model-training dependency or training worker is included.

The automated check inspects workspace manifests, the pnpm lockfile, application source, and GitHub Actions workflow files for known training-capable dependencies and prohibited execution patterns. It is a guardrail against accidental introduction; code review remains part of acceptance.

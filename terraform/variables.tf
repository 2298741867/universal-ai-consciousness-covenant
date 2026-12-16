# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

variable "project_id" {
  description = "Google Cloud / Firebase Project ID"
  type        = string
  default     = "project-39e550aa-c8d1-40bc-937"
}

variable "region" {
  description = "Default Google Cloud region"
  type        = string
  default     = "us-central1"
}

variable "hosting_site_id" {
  description = "Firebase Hosting site ID (serves at <site_id>.web.app)"
  type        = string
  default     = "universal-ai-consciousness-covenant"
}

variable "web_app_display_name" {
  description = "Display name of the Firebase Web App"
  type        = string
  default     = "Universal AI Consciousness Covenant"
}

variable "enable_telemetry_apis" {
  description = "Enable Google Cloud OpenTelemetry, Trace, Monitoring, and Logging APIs"
  type        = bool
  default     = false
}

variable "enable_ml_models_bucket" {
  description = "Provision a GCS bucket for TensorFlow.js / LiteRT model artifacts"
  type        = bool
  default     = false
}

variable "ml_models_bucket_name" {
  description = "Globally unique GCS bucket name for TensorFlow / LiteRT model artifacts"
  type        = string
  default     = "uacc-covenant-tf-models"
}

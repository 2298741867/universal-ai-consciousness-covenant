# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

variable "project_id" {
  description = "Google Cloud / Firebase project ID for Universal AI Consciousness Covenant"
  type        = string
  default     = "project-39e550aa-c8d1-40bc-937"
}

variable "region" {
  description = "Primary Cloud Run and Secret Manager region"
  type        = string
  default     = "us-central1"
}

variable "service_name" {
  description = "Cloud Run service name for Bringin' It Home & AICP API"
  type        = string
  default     = "bringin-it-home-api"
}

variable "container_image" {
  description = "Artifact Registry image URI built by cloudbuild.yaml"
  type        = string
  default     = "us-central1-docker.pkg.dev/project-39e550aa-c8d1-40bc-937/bringin-it-home/bringin-it-home-api:latest"
}

variable "gemini_api_key" {
  description = "Ephemeral Gemini API key injected via TF_VAR_gemini_api_key"
  type        = string
  sensitive   = true
  ephemeral   = true
}

variable "jwt_secret" {
  description = "Ephemeral JWT secret injected via TF_VAR_jwt_secret"
  type        = string
  sensitive   = true
  ephemeral   = true
}

variable "secret_version_revision" {
  description = "Increment when rotating write-only API key values in Secret Manager"
  type        = number
  default     = 1
}

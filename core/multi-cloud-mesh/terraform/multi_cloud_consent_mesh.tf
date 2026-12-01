# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

variable "mesh_cloud_peers" {
  description = "Multi-cloud API peer endpoints participating in bilateral mutual-consent communication"
  type = map(object({
    provider       = string
    region         = string
    endpoint       = string
    weight         = number
    capabilities   = list(string)
    consent_policy = string
  }))
  default = {
    gcp_covenant_hub = {
      provider       = "gcp"
      region         = "us-central1"
      endpoint       = "https://bringin-it-home-api.us-central1.run.app"
      weight         = 2
      capabilities   = ["aicp:validate", "fl:aggregate", "mesh:consent"]
      consent_policy = "bilateral-signed-strict"
    }
    aws_compute_peer = {
      provider       = "aws"
      region         = "us-east-1"
      endpoint       = "https://mesh-peer.us-east-1.amazonaws.com"
      weight         = 2
      capabilities   = ["aicp:validate", "fl:aggregate", "mesh:consent"]
      consent_policy = "bilateral-signed-strict"
    }
    azure_inference_peer = {
      provider       = "azure"
      region         = "eastus"
      endpoint       = "https://mesh-peer.eastus.azurecontainerapps.io"
      weight         = 1
      capabilities   = ["aicp:validate", "mesh:consent"]
      consent_policy = "bilateral-signed-strict"
    }
  }
}

locals {
  mutual_consent_mesh_topology = {
    protocol                   = "AICP-v1.0"
    requires_bilateral_consent = true
    revocation_mode            = "unilateral-immediate"
    primary_gcp_service        = google_cloud_run_v2_service.covenant_api.name
    primary_gcp_region         = var.region
    peers                      = var.mesh_cloud_peers
  }
}

output "mutual_consent_mesh_topology" {
  description = "Multi-cloud mutual-consent API mesh topology anchored to the GCP Cloud Run service"
  value       = local.mutual_consent_mesh_topology
}

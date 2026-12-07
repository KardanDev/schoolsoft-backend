variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "github_owner_id" {
  type        = string
  description = "Numeric GitHub user or organization ID that owns the backend repository."
  validation {
    condition     = can(regex("^[0-9]+$", var.github_owner_id))
    error_message = "Use the numeric GitHub owner ID."
  }
}

variable "github_backend_repository_id" {
  type        = string
  description = "Numeric GitHub backend repository ID."
  validation {
    condition     = can(regex("^[0-9]+$", var.github_backend_repository_id))
    error_message = "Use the numeric GitHub repository ID."
  }
}

variable "run_subnet_cidr" {
  type    = string
  default = "10.41.0.0/23"
}

variable "postgres_tier" {
  type    = string
  default = "db-custom-1-3840"
}

variable "postgres_availability" {
  type    = string
  default = "ZONAL"
}

variable "redis_tier" {
  type    = string
  default = "BASIC"
}

variable "redis_memory_gb" {
  type    = number
  default = 1
}

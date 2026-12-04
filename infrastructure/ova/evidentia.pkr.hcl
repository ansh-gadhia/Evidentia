# Packer template — builds the Evidentia VMware OVA from Ubuntu 24.04.
# Adapt `sources` to your builder (vmware-iso shown; qemu/virtualbox analogous).

packer {
  required_plugins {
    vmware = {
      version = ">= 1.0.0"
      source  = "github.com/hashicorp/vmware"
    }
  }
}

variable "version" {
  type    = string
  default = "0.1.0"
}

variable "iso_url" {
  type    = string
  default = "https://releases.ubuntu.com/24.04/ubuntu-24.04-live-server-amd64.iso"
}

variable "iso_checksum" {
  type    = string
  default = "sha256:REPLACE_WITH_RELEASE_CHECKSUM"
}

source "vmware-iso" "evidentia" {
  vm_name          = "evidentia-${var.version}"
  guest_os_type    = "ubuntu-64"
  iso_url          = var.iso_url
  iso_checksum     = var.iso_checksum
  cpus             = 4
  memory           = 8192
  disk_size        = 204800            # 200 GB
  http_directory   = "http"
  ssh_username     = "evidentia"
  ssh_password     = "evidentia-build-only"  # build-time only; disabled on first boot
  ssh_timeout      = "30m"
  shutdown_command = "echo 'evidentia-build-only' | sudo -S shutdown -P now"

  boot_command = [
    "<wait>e<wait>",
    "<down><down><down><end>",
    " autoinstall ds=nocloud-net;s=http://{{ .HTTPIP }}:{{ .HTTPPort }}/",
    "<f10>"
  ]
}

build {
  name    = "evidentia"
  sources = ["source.vmware-iso.evidentia"]

  # Copy the repository into the build VM.
  provisioner "file" {
    source      = "../../"
    destination = "/tmp/evidentia"
  }

  provisioner "shell" {
    execute_command = "echo 'evidentia-build-only' | sudo -S bash '{{ .Path }}'"
    scripts         = ["scripts/provision.sh"]
  }

  post-processor "manifest" {
    output = "output/manifest.json"
  }
}

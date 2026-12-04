# Evidentia OVA Appliance

Builds a preconfigured **VMware OVA** running Evidentia on **Ubuntu 24.04 LTS**, using
[Packer](https://www.packer.io/) for image build, Ubuntu autoinstall + a provision
script for setup, and **systemd** + a **first-boot** unit for runtime.

```
infrastructure/ova/
├── evidentia.pkr.hcl              # Packer template (builds the OVA)
├── http/
│   ├── user-data              # Ubuntu autoinstall (cloud-init) config
│   └── meta-data              # (empty) cloud-init meta-data
├── scripts/
│   └── provision.sh           # Runs in the build VM: installs Docker + Evidentia
└── firstboot/
    └── evidentia-firstboot.sh     # Runs on the appliance's FIRST boot only
```

(systemd units live in `infrastructure/systemd/`.)

## Prerequisites

- Packer 1.10+ with the `vmware-iso` plugin (or adapt to `qemu`/`virtualbox-iso`).
- ~20 GB free disk for the build; VMware Workstation/Fusion or ESXi as the builder.

## Build

```bash
cd infrastructure/ova
packer init evidentia.pkr.hcl
packer build evidentia.pkr.hcl          # -> output/evidentia-<version>.ova
# or from the repo root:
make ova
```

## What the build does

1. **Autoinstall** Ubuntu 24.04 (`http/user-data`): base OS, SSH, a `evidentia` user.
2. **Provision** (`scripts/provision.sh`): installs Docker Engine + Compose plugin,
   copies the repo to `/opt/evidentia`, pre-builds images, installs the systemd units,
   and hardens the host (UFW allow 443, unattended-upgrades, key-only SSH, AppArmor).
3. **First boot** is deferred to the appliance via `evidentia-firstboot.service`, which
   runs `firstboot/evidentia-firstboot.sh` exactly once.

## First boot on the appliance (automatic)

`evidentia-firstboot.sh`:
- Generates strong `SECRET_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` and writes
  `/opt/evidentia/.env` (no shipped default secrets).
- Generates a one-time admin password and a self-signed TLS cert.
- Brings up the production stack, runs migrations, seeds roles + the admin.
- Prints the appliance URL and one-time admin password to the console / MOTD.
- Disables itself so subsequent boots just start the stack.

## Operator runbook

1. Import the OVA into VMware. Recommended sizing: **4 vCPU, 16 GB RAM, 200+ GB disk**.
   Attach the appliance to an **isolated forensic network** (see SecurityGuide.md).
2. Power on; read the console for the IP and one-time admin password.
3. Browse to `https://<appliance-ip>/`, log in, and immediately:
   - Change the admin password.
   - Replace the self-signed TLS cert with a CA-signed one (`/opt/evidentia/infrastructure/tls/`).
   - Create analyst accounts and assign roles.
4. (Recommended) Place the evidence volume on a LUKS-encrypted disk.

See [../../docs/DeploymentGuide.md](../../docs/DeploymentGuide.md).

# stackberth

Install and run [Stackberth](https://github.com/anbturki/stackberth), a self-hosted app platform, with one command.

```bash
npx stackberth
```

You need Docker with Compose, and Node.js 20.12 or later. With Bun, run `bunx stackberth`.

The command opens a setup page in your browser. It asks where Stackberth should run and who the first administrator is, then downloads and starts it. The page is served from your own machine and only opens with the link printed in your terminal.

Run the command again at any time to change the settings.

## Commands

| Command                        | Does                                          |
| ------------------------------ | --------------------------------------------- |
| `npx stackberth`               | Install, or change the settings               |
| `npx stackberth status`        | Show what is running                          |
| `npx stackberth logs`          | Follow the logs                               |
| `npx stackberth code`          | Show the latest sign-in code of a local trial |
| `npx stackberth stop`          | Stop, and keep the data                       |
| `npx stackberth start`         | Start again                                   |
| `npx stackberth@latest update` | Move to the newest version                    |

## Options

| Option            | Does                                                   |
| ----------------- | ------------------------------------------------------ |
| `--dir <path>`    | Keep the settings somewhere other than `~/.stackberth` |
| `--port <number>` | Use a fixed port for the setup page                    |
| `--no-open`       | Do not open the browser                                |
| `--quiet`         | Print errors only                                      |

## On a remote server

Pick a port, and forward it from your own computer:

```bash
npx stackberth --port 4000
```

```bash
ssh -L 4000:127.0.0.1:4000 you@your-server
```

Then open the printed link on your own computer.

## Settings and data

Settings and generated keys are in `~/.stackberth/.env`. Back that file up: stored secrets cannot be read without its keys. The database is in the Docker volume `stackberth_postgres-data`.

Read the [documentation](https://anbturki.github.io/stackberth/) for servers, apps, backups and security.

## Licence

[Apache-2.0](https://github.com/anbturki/stackberth/blob/main/LICENSE)

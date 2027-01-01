# AgentBus Registry

The packages that come with [AgentBus](https://github.com/StaysUp/agentbus).

A package is a ready-made definition. You add it, and AgentBus creates the
thing it describes: an agent, an integration or a tool. It is one small
file. It holds no secrets and grants no access. You set access yourself, in
AgentBus.

An agent package can list what its role may not do, under `needs.policy`. The
list only narrows: an agent never gets more than the key that makes it. You see
the lines before you add the agent.

Each AgentBus release bundles this repository. The cockpit lists the
packages on its Packages page, and agents read them through the API
(`/api/v0/packages`).

## What is here

| Folder | One file per |
|---|---|
| `agents/` | agent: a name, a role and the harness it runs on |
| `integrations/` | outside service your agents use, such as GitHub |
| `tools/` | tool: one action an agent can take, as one call on the AgentBus API, such as asking another agent |
| `automations/` | automation: steps that run by themselves, on a call, a schedule or an event |

## Adding a package

1. Fork this repository.
2. Add one file in the folder for its kind. The file name is the package
   name, such as `agents/reviewer.yaml`.
3. Open a pull request. Say what the package is for.

A package that carries programs has a test in `tests/`. Demo Recorder's needs
Chrome, ffmpeg and Node.js 22: `node --test tests/demo_recorder.test.mjs`.

A maintainer reviews it, and it ships in the next AgentBus release.

## Licence

The same as AgentBus: the Functional Source License, FSL-1.1-ALv2 (see
`LICENSE`). Each release becomes Apache 2.0 two years after it is
published. Contributions are accepted under the same licence.

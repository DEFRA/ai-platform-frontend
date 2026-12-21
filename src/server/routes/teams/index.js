import { addMemberController } from './add-member-controller.js'
import { addressRedirects } from './address-redirects.js'
import { clientSecretsController } from './client-secrets-controller.js'
import { teamsController } from './controller.js'
import { detailsController } from './details-controller.js'
import {
  memberRoleController,
  membersController,
  removeMemberController
} from './members-controller.js'
import { removeModelController } from './models-controller.js'
import { peopleSearchController } from './people-search-controller.js'
import { usageController } from './usage-controller.js'

const secrets =
  '/teams/{slug}/environments/{environment}/client-secrets/{credentialId}'
// Where a client secret's pages were, before the environment was in the
// address.
const oldSecrets = '/teams/{slug}/client-secrets/{credentialId}'
const removeModel =
  '/teams/{slug}/environments/{environment}/models/{deploymentId}/remove'

const routes = [
  {
    method: 'GET',
    path: '/teams',
    handler: teamsController.list.get.handler
  },
  {
    method: 'GET',
    path: '/teams/new',
    options: teamsController.newTeam.get.options,
    handler: teamsController.newTeam.get.handler
  },
  {
    method: 'POST',
    path: '/teams/new',
    options: teamsController.newTeam.post.options,
    handler: teamsController.newTeam.post.handler
  },
  {
    method: 'GET',
    path: '/teams/new/check',
    handler: teamsController.check.get.handler
  },
  {
    method: 'POST',
    path: '/teams/new/check',
    handler: teamsController.check.post.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}',
    handler: teamsController.team.get.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/usage',
    handler: usageController.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/details',
    handler: detailsController.show.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/details/service-code',
    options: detailsController.serviceCode.get.options,
    handler: detailsController.serviceCode.get.handler
  },
  {
    method: 'POST',
    path: '/teams/{slug}/details/service-code',
    options: detailsController.serviceCode.post.options,
    handler: detailsController.serviceCode.post.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/details/description',
    options: detailsController.description.get.options,
    handler: detailsController.description.get.handler
  },
  {
    method: 'POST',
    path: '/teams/{slug}/details/description',
    options: detailsController.description.post.options,
    handler: detailsController.description.post.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/members',
    handler: membersController.list.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/members/add',
    options: addMemberController.get.options,
    handler: addMemberController.get.handler
  },
  {
    method: 'POST',
    path: '/teams/{slug}/members/add',
    options: addMemberController.post.options,
    handler: addMemberController.post.handler
  },
  {
    method: 'POST',
    path: '/teams/{slug}/members/add/people',
    options: peopleSearchController.options,
    handler: peopleSearchController.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/members/{memberId}/role',
    handler: memberRoleController.get.handler
  },
  {
    method: 'POST',
    path: '/teams/{slug}/members/{memberId}/role',
    options: memberRoleController.post.options,
    handler: memberRoleController.post.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/members/{memberId}/remove',
    handler: removeMemberController.get.handler
  },
  {
    method: 'POST',
    path: '/teams/{slug}/members/{memberId}/remove',
    handler: removeMemberController.post.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/models',
    handler: addressRedirects.modelsTab.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/models/{deploymentId}/remove',
    handler: removeModelController.moved.handler
  },
  {
    method: 'GET',
    path: removeModel,
    handler: removeModelController.get.handler
  },
  {
    method: 'POST',
    path: removeModel,
    handler: removeModelController.post.handler
  },
  {
    method: 'GET',
    path: '/teams/{slug}/{environment}',
    handler: addressRedirects.environmentSetUp.handler
  },
  ...[
    ['view', addressRedirects.clientSecretView],
    ['revealed', addressRedirects.clientSecretRevealed],
    ['rotate', addressRedirects.clientSecretRotate],
    ['rotated', addressRedirects.clientSecretRotated],
    ['revoke', addressRedirects.clientSecretRevoke]
  ].map(([step, { handler }]) => ({
    method: 'GET',
    path: `${oldSecrets}/${step}`,
    handler
  })),
  {
    method: 'GET',
    path: `${secrets}/view`,
    handler: clientSecretsController.reveal.get.handler
  },
  {
    method: 'POST',
    path: `${secrets}/view`,
    options: clientSecretsController.reveal.post.options,
    handler: clientSecretsController.reveal.post.handler
  },
  {
    method: 'GET',
    path: `${secrets}/revealed`,
    handler: clientSecretsController.revealed.get.handler
  },
  {
    method: 'GET',
    path: `${secrets}/rotate`,
    handler: clientSecretsController.rotate.get.handler
  },
  {
    method: 'POST',
    path: `${secrets}/rotate`,
    handler: clientSecretsController.rotate.post.handler
  },
  {
    method: 'GET',
    path: `${secrets}/revoke`,
    handler: clientSecretsController.revoke.get.handler
  },
  {
    method: 'POST',
    path: `${secrets}/revoke`,
    handler: clientSecretsController.revoke.post.handler
  }
]

/**
 * Sets up the routes for a person's teams (B08): the list, creating a team,
 * a team's Overview, Usage, Members and Details tabs, adding, changing and
 * removing its members, changing its service code and description, removing
 * one of its models, its client secrets (all on an environment's own
 * address), and the permanent redirects from the addresses that now belong
 * to the Environments and deployments section.
 * Protected by the global sign-in gate
 * (src/server/plugins/require-sign-in-globally.js).
 * These routes are registered in src/server/plugins/router.js.
 */
const teams = {
  plugin: {
    name: 'teams',
    register (server) {
      server.route(routes)
    }
  }
}

export {
  teams
}

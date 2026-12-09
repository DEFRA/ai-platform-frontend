import { adminAuditController } from './audit.js'
import { adminController } from './controller.js'
import { adminCredentialsController } from './deployment-credentials.js'
import { adminFederationRemoveController } from
  './deployment-federation-remove.js'
import { adminOperationController } from './deployment-operations.js'
import { adminSecretRevokeController } from './deployment-secret-revoke.js'
import { adminDeploymentController } from './deployment.js'
import { adminDeploymentsController } from './deployments.js'
import {
  adminAddMemberController,
  adminPeopleSearchController,
  adminRemoveMemberController
} from './members.js'
import { adminPlatformDeployController } from './platform-deploy.js'
import { adminPlatformOperationController } from './platform-operation.js'
import { adminPlatformController } from './platform.js'
import { adminTeamLifecycleController } from './team-lifecycle.js'
import { adminUsageController } from './usage.js'

const team = '/admin/teams/{id}'
const deployment = '/admin/deployments/{teamId}/{environment}'

// The pages of the credential actions: which environments, a reason (Disable)
// and the confirmation after.
function credentialRoutes () {
  const { disable, disableReason, disabled, enable } =
    adminCredentialsController
  const pages = [
    { path: 'disable', page: disable },
    { path: 'disable/reason', page: disableReason },
    { path: 'enable', page: enable }
  ]

  return [
    ...pages.flatMap(({ path, page }) => [
      {
        method: 'GET',
        path: `${deployment}/credentials/${path}`,
        handler: page.get.handler
      },
      {
        method: 'POST',
        path: `${deployment}/credentials/${path}`,
        handler: page.post.handler
      }
    ]),
    {
      method: 'GET',
      path: `${deployment}/credentials/disabled`,
      handler: disabled.handler
    }
  ]
}

// The pages that disable a team (a reason) and the button that enables it.
// Neither asks about environments: a team is environment-agnostic.
function lifecycleRoutes () {
  const { disable, disablePost, enable } = adminTeamLifecycleController

  return [
    { method: 'GET', path: `${team}/disable`, handler: disable.get.handler },
    { method: 'POST', path: `${team}/disable`, handler: disablePost.handler },
    { method: 'POST', path: `${team}/enable`, handler: enable.handler }
  ]
}

// Deploying a release to an environment: which release, then the check.
function platformDeployRoutes () {
  const { select, check } = adminPlatformDeployController
  const pages = [
    { path: '/admin/platform/{environment}/deploy', page: select },
    { path: '/admin/platform/{environment}/deploy/check', page: check }
  ]

  return pages.flatMap(({ path, page }) => [
    {
      method: 'GET',
      path,
      options: page.get.options,
      handler: page.get.handler
    },
    {
      method: 'POST',
      path,
      options: page.post.options,
      handler: page.post.handler
    }
  ])
}

const routes = [
  ...credentialRoutes(),
  {
    method: 'GET',
    path: `${deployment}/credentials/{credentialId}/revoke`,
    handler: adminSecretRevokeController.get.handler
  },
  {
    method: 'POST',
    path: `${deployment}/credentials/{credentialId}/revoke`,
    handler: adminSecretRevokeController.post.handler
  },
  {
    method: 'GET',
    path: `${deployment}/federations/{federationId}/remove`,
    handler: adminFederationRemoveController.get.handler
  },
  {
    method: 'POST',
    path: `${deployment}/federations/{federationId}/remove`,
    handler: adminFederationRemoveController.post.handler
  },
  ...lifecycleRoutes(),
  { method: 'GET', path: '/admin', handler: adminController.index.handler },
  {
    method: 'GET',
    path: '/admin/teams',
    handler: adminController.teams.handler
  },
  { method: 'GET', path: team, handler: adminController.team.handler },
  {
    method: 'GET',
    path: '/admin/deployments',
    handler: adminDeploymentsController.handler
  },
  {
    method: 'GET',
    path: deployment,
    handler: adminDeploymentController.get.handler
  },
  {
    method: 'POST',
    path: `${deployment}/models/{entryId}/reconcile`,
    handler: adminDeploymentController.reconcile.handler
  },
  {
    method: 'POST',
    path: `${deployment}/models/{entryId}/retry`,
    handler: adminDeploymentController.retry.handler
  },
  {
    method: 'POST',
    path: `${deployment}/operations/{operationId}/reconcile`,
    handler: adminOperationController.reconcile.handler
  },
  {
    method: 'POST',
    path: `${deployment}/operations/{operationId}/retry`,
    handler: adminOperationController.retry.handler
  },
  {
    method: 'GET',
    path: '/admin/platform',
    handler: adminPlatformController.handler
  },
  ...platformDeployRoutes(),
  {
    method: 'GET',
    path: '/admin/platform/operations/{operationId}',
    handler: adminPlatformOperationController.get.handler
  },
  {
    method: 'POST',
    path: '/admin/platform/operations/{operationId}/retry',
    handler: adminPlatformOperationController.retry.handler
  },
  {
    method: 'GET',
    path: '/admin/usage',
    handler: adminUsageController.handler
  },
  {
    method: 'GET',
    path: '/admin/audit',
    handler: adminAuditController.handler
  },
  {
    method: 'GET',
    path: `${team}/members/add`,
    options: adminAddMemberController.get.options,
    handler: adminAddMemberController.get.handler
  },
  {
    method: 'POST',
    path: `${team}/members/add`,
    options: adminAddMemberController.post.options,
    handler: adminAddMemberController.post.handler
  },
  {
    method: 'POST',
    path: `${team}/members/add/people`,
    options: adminPeopleSearchController.options,
    handler: adminPeopleSearchController.handler
  },
  {
    method: 'GET',
    path: `${team}/members/{memberId}/remove`,
    handler: adminRemoveMemberController.get.handler
  },
  {
    method: 'POST',
    path: `${team}/members/{memberId}/remove`,
    handler: adminRemoveMemberController.post.handler
  }
]

/**
 * Sets up the Platform Admin area (B31): the Teams tab (every team, a team's
 * page, adding and removing its members, disabling and enabling it), the
 * Deployments tab (each team's
 * deployment in an environment, its health and its credentials) and the Audit
 * log tab. Protected by the global
 * sign-in gate (src/server/plugins/require-sign-in-globally.js); who may use
 * a page is the backend's decision, asked on every request.
 * These routes are registered in src/server/plugins/router.js.
 */
const admin = {
  plugin: {
    name: 'admin',
    register (server) {
      server.route(routes)
    }
  }
}

export {
  admin
}

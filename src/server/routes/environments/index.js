import { applicationController } from './application-controller.js'
import { clientSecretAddController } from './client-secret-add.js'
import { environmentsController } from './controller.js'
import { federateCheck } from './federate-check.js'
import { federateEnvironments } from './federate-environments.js'
import { federateProgress } from './federate-progress.js'
import { federateQuestions } from './federate-questions.js'
import { limitsController } from './limits-controller.js'
import { movedAddresses } from './moved-addresses.js'
import { setUpApplicationsController } from './set-up-applications.js'
import { environmentSetUpController } from './set-up-controller.js'
import { usageController } from './usage-controller.js'

const teamEnvironments = '/teams/{slug}/environments'
const environment = `${teamEnvironments}/{environment}`
const limits = `${environment}/limits`
const setUp = `${environment}/set-up`
const clientSecrets = '/environments/{slug}/{environment}/client-secrets'
const federate = '/environments/{slug}/federate'
const application = '/environments/{slug}/{environment}/applications/{id}'
const oldEnvironment = '/environments/{slug}/{environment}'

// A step of the Federate journey: the page, and the form it posts.
function stepRoutes (path, step) {
  return [
    {
      method: 'GET',
      path,
      options: step.get.options,
      handler: step.get.handler
    },
    {
      method: 'POST',
      path,
      options: step.post.options,
      handler: step.post.handler
    }
  ]
}

// Where each of these used to be: GETs only, which move permanently.
const movedRoutes = [
  ['/environments', movedAddresses.list],
  ['/environments/{slug}', movedAddresses.teamEnvironments],
  [oldEnvironment, movedAddresses.environment],
  [`${oldEnvironment}/limits`, movedAddresses.limits],
  [`${oldEnvironment}/limits/check`, movedAddresses.limitsCheck],
  [`${oldEnvironment}/set-up`, movedAddresses.setUp],
  [`${oldEnvironment}/set-up/applications`, movedAddresses.setUpApplications]
].map(([path, { handler }]) => ({ method: 'GET', path, handler }))

const routes = [
  ...movedRoutes,
  {
    method: 'GET',
    path: teamEnvironments,
    handler: environmentsController.overview.handler
  },
  {
    method: 'GET',
    path: environment,
    handler: environmentsController.environment.handler
  },
  {
    method: 'GET',
    path: limits,
    handler: limitsController.question.get.handler
  },
  {
    method: 'POST',
    path: limits,
    options: limitsController.question.post.options,
    handler: limitsController.question.post.handler
  },
  {
    method: 'GET',
    path: `${limits}/check`,
    handler: limitsController.check.get.handler
  },
  {
    method: 'POST',
    path: `${limits}/check`,
    options: limitsController.check.post.options,
    handler: limitsController.check.post.handler
  },
  {
    method: 'GET',
    path: '/environments/{slug}/{environment}/usage',
    handler: usageController.handler
  },
  {
    method: 'GET',
    path: setUp,
    handler: environmentSetUpController.get.handler
  },
  {
    method: 'POST',
    path: setUp,
    options: environmentSetUpController.post.options,
    handler: environmentSetUpController.post.handler
  },
  {
    method: 'GET',
    path: `${setUp}/applications`,
    handler: setUpApplicationsController.get.handler
  },
  {
    method: 'POST',
    path: `${setUp}/applications`,
    options: setUpApplicationsController.post.options,
    handler: setUpApplicationsController.post.handler
  },
  ...stepRoutes(federate, federateQuestions.where),
  ...stepRoutes(`${federate}/service`, federateQuestions.service),
  ...stepRoutes(`${federate}/principal-id`, federateQuestions.principalId),
  ...stepRoutes(`${federate}/name`, federateQuestions.name),
  ...stepRoutes(`${federate}/environments`, federateEnvironments),
  {
    method: 'GET',
    path: `${federate}/check`,
    handler: federateCheck.get.handler
  },
  {
    method: 'POST',
    path: `${federate}/check`,
    options: federateCheck.post.options,
    handler: federateCheck.post.handler
  },
  {
    method: 'GET',
    path: `${federate}/progress/{id}`,
    handler: federateProgress.get.handler
  },
  {
    method: 'GET',
    path: `${application}/change`,
    handler: applicationController.change.handler
  },
  {
    method: 'GET',
    path: `${application}/remove`,
    handler: applicationController.remove.get.handler
  },
  {
    method: 'POST',
    path: `${application}/remove`,
    handler: applicationController.remove.post.handler
  },
  {
    method: 'GET',
    path: `${clientSecrets}/add`,
    handler: clientSecretAddController.add.get.handler
  },
  {
    method: 'POST',
    path: `${clientSecrets}/add`,
    options: clientSecretAddController.add.post.options,
    handler: clientSecretAddController.add.post.handler
  },
  {
    method: 'GET',
    path: `${clientSecrets}/added`,
    handler: clientSecretAddController.added.get.handler
  }
]

/**
 * Sets up the routes of a team's environments (B30): its list, one of its
 * environments (by slug), its limits, and setting up another environment from
 * its models in the first; and still under `/environments`, until each moves
 * with its page, the applications (B18) it federates, changes or removes,
 * its client secrets and its usage. The old addresses of what moved redirect.
 * One team at a time: each address carries its team. Protected by the global
 * sign-in gate (src/server/plugins/require-sign-in-globally.js). Registered in
 * src/server/plugins/router.js.
 */
const environments = {
  plugin: {
    name: 'environments',
    register (server) {
      server.route(routes)
    }
  }
}

export {
  environments
}

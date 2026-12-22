import { getSessionUser } from '../../common/helpers/session.js'
import { loadHomeView } from './home-view.js'

const HEADING = 'Get AI model access'

/**
 * Home page (`/`): the front door. Signed-out visitors get the hero alone,
 * with its start button to sign-in; signed-in people get what needs their
 * attention, their teams and the support box under it.
 */
const homeController = {
  async handler (request, h) {
    if (!getSessionUser(request)) {
      return h.view('home/index', {
        pageTitle: 'Home',
        heading: HEADING,
        signedIn: false
      })
    }

    return h.view('home/index', {
      pageTitle: 'Home',
      heading: HEADING,
      signedIn: true,
      ...(await loadHomeView(request))
    })
  }
}

export {
  homeController
}

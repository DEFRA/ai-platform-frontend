import { getResearchDays } from '../../common/helpers/limits.js'
import { getSessionUser } from '../../common/helpers/session.js'
import { loadHomeView } from './home-view.js'

const HEADING = 'Get AI model access'

/**
 * Home page (`/`): the front door. Signed-out visitors get what the service
 * is and the two ways to get access; signed-in people get the two ways in,
 * what needs their attention, their teams and their own keys.
 */
const homeController = {
  async handler (request, h) {
    if (!getSessionUser(request)) {
      return h.view('home/index', {
        pageTitle: 'Home',
        heading: HEADING,
        signedIn: false,
        researchDays: await getResearchDays(request)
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

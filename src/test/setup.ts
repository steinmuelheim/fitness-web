import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())

// Generous async-util timeout for loaded machines (CI, parallel test files). waitFor/findBy return as soon as the
// condition holds, so this costs nothing on the passing path.
configure({ asyncUtilTimeout: 5000 })

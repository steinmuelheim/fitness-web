import AppRoot from './app/AppRoot'
import { RepoProvider } from './app/RepoContext'

export default function App() {
  return (
    <RepoProvider>
      <AppRoot />
    </RepoProvider>
  )
}

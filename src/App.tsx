import { HashRouter, Navigate, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { ErrorBox, Loading } from './components/ui'
import { AuthProvider, useAuth } from './lib/auth'
import { StructureProvider, useStructure } from './lib/structure'
import { isConfigured } from './lib/supabase'
import { FullLoading, NotConfigured, Pending } from './pages/Gates'
import { ItemDetail } from './pages/ItemDetail'
import { ItemForm } from './pages/ItemForm'
import { ItemList } from './pages/ItemList'
import { Login } from './pages/Login'
import { More } from './pages/More'
import { Play } from './pages/Play'
import { Practice } from './pages/Practice'
import { Settings } from './pages/Settings'
import { Users } from './pages/Users'
import { Check } from './pages/Check'
import { Import } from './pages/Import'

function Home() {
  const s = useStructure()
  if (s.loading) return <Loading />
  if (s.error) return <ErrorBox>{s.error}</ErrorBox>
  const first = s.types[0]
  return first ? <Navigate to={`/t/${first.key}`} replace /> : <div className="text-mute">No record types yet.</div>
}

function Signed() {
  return (
    <StructureProvider>
      <Routes>
        {/* The game is full screen: no menus in front of the operator. */}
        <Route path="/play" element={<Play />} />
        <Route path="*" element={<WithMenu />} />
      </Routes>
    </StructureProvider>
  )
}

function WithMenu() {
  const { isAdmin, canEdit } = useAuth()
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/t/:typeKey" element={<ItemList />} />
        <Route path="/t/:typeKey/new" element={canEdit ? <ItemForm /> : <Navigate to="/" replace />} />
        <Route path="/t/:typeKey/:id" element={<ItemDetail />} />
        <Route path="/t/:typeKey/:id/edit" element={canEdit ? <ItemForm /> : <Navigate to="/" replace />} />
        <Route path="/practice" element={<Practice />} />
        <Route path="/more" element={<More />} />
        <Route path="/import" element={canEdit ? <Import /> : <Navigate to="/" replace />} />
        {isAdmin && <Route path="/check" element={<Check />} />}
        {isAdmin && <Route path="/users" element={<Users />} />}
        {isAdmin && <Route path="/settings" element={<Settings />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

function Gate() {
  const { session, profile, loading } = useAuth()
  if (loading) return <FullLoading />
  if (!session) return <Login />
  if (!profile || profile.role === 'pending') return <Pending />
  return <Signed />
}

export default function App() {
  if (!isConfigured) return <NotConfigured />
  return (
    <HashRouter>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </HashRouter>
  )
}

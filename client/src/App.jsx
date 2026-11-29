import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Header from './components/Header.jsx';
import ReleaseListPage from './pages/ReleaseListPage.jsx';
import './App.css';

function App() {
  return (
    <BrowserRouter>
      <div className="app">
        <Header />
        <main className="main-content">
          <Routes>
            {/* One route keeps the list mounted; /releases/:id opens the side panel. */}
            <Route path="*" element={<ReleaseListPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;

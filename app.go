package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const maxPDFSize = 150 * 1024 * 1024

type App struct {
	ctx   context.Context
	mu    sync.RWMutex
	path  string
	token string
}

type Document struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

func NewApp() *App { return &App{} }

func (a *App) startup(ctx context.Context) { a.ctx = ctx }

func validatePDF(f *os.File) error {
	info, err := f.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() > maxPDFSize {
		return fmt.Errorf("El PDF debe ser un archivo de hasta 150 MB")
	}
	header := make([]byte, 5)
	if _, err := f.ReadAt(header, 0); err != nil || string(header) != "%PDF-" {
		return fmt.Errorf("El archivo no tiene una cabecera PDF válida")
	}
	return nil
}

// OpenPDF grants access only to the file explicitly chosen in the native dialog.
func (a *App) OpenPDF() (*Document, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:   "Abrir un libro PDF",
		Filters: []runtime.FileFilter{{DisplayName: "Documentos PDF", Pattern: "*.pdf"}},
	})
	if err != nil || path == "" {
		return nil, err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("No se puede abrir el archivo: %w", err)
	}
	defer f.Close()
	if err := validatePDF(f); err != nil {
		return nil, err
	}
	key := make([]byte, 24)
	if _, err := rand.Read(key); err != nil {
		return nil, fmt.Errorf("No se pudo autorizar el documento: %w", err)
	}
	token := hex.EncodeToString(key)
	a.mu.Lock()
	a.path, a.token = path, token
	a.mu.Unlock()
	return &Document{Name: filepath.Base(path), URL: "/document/" + token}, nil
}

// servePDF supports range requests without copying the whole PDF into the Go heap.
func (a *App) servePDF(w http.ResponseWriter, r *http.Request) {
	a.mu.RLock()
	path, token := a.path, a.token
	a.mu.RUnlock()
	if token == "" || r.URL.Path != "/document/"+token {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Método no permitido", http.StatusMethodNotAllowed)
		return
	}
	f, err := os.Open(path)
	if err != nil {
		http.Error(w, "El archivo ya no está disponible", http.StatusNotFound)
		return
	}
	defer f.Close()
	if err := validatePDF(f); err != nil {
		http.Error(w, "El archivo ha cambiado o no es válido", http.StatusUnprocessableEntity)
		return
	}
	info, err := f.Stat()
	if err != nil {
		http.Error(w, "No se puede leer el archivo", http.StatusInternalServerError)
		return
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		http.Error(w, "No se puede leer el archivo", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, "document.pdf", info.ModTime(), f)
}

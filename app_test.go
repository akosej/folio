package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "book.pdf")
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestValidatePDF(t *testing.T) {
	for _, tc := range []struct {
		name, data string
		valid      bool
	}{
		{"header", "%PDF-1.7\nbody", true},
		{"empty", "", false},
		{"other file", "<html>not PDF</html>", false},
		{"short", "%PD", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, err := os.Open(testFile(t, tc.data))
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			if err := validatePDF(f); (err == nil) != tc.valid {
				t.Fatalf("validatePDF = %v", err)
			}
		})
	}
	t.Run("oversize", func(t *testing.T) {
		f, err := os.OpenFile(testFile(t, "%PDF-1.7"), os.O_RDWR, 0600)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		if err := f.Truncate(maxPDFSize + 1); err != nil {
			t.Fatal(err)
		}
		if validatePDF(f) == nil {
			t.Fatal("oversized PDF accepted")
		}
	})
	t.Run("directory", func(t *testing.T) {
		f, err := os.Open(t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		if validatePDF(f) == nil {
			t.Fatal("directory accepted")
		}
	})
}

func TestServePDF(t *testing.T) {
	a := NewApp()
	path := testFile(t, "%PDF-1.7\nhello")
	a.path, a.token = path, "chosen"
	for _, tc := range []struct {
		name, method, url, byteRange string
		code                         int
		body                         string
	}{
		{"not chosen", "GET", "/document/other", "", 404, ""},
		{"traversal", "GET", "/document/chosen/../book.pdf", "", 404, ""},
		{"method", "POST", "/document/chosen", "", 405, ""},
		{"whole", "GET", "/document/chosen", "", 200, "%PDF-1.7\nhello"},
		{"range", "GET", "/document/chosen", "bytes=0-4", 206, "%PDF-"},
		{"invalid range", "GET", "/document/chosen", "bytes=900-999", 416, ""},
		{"head", "HEAD", "/document/chosen", "", 200, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			request := httptest.NewRequest(tc.method, tc.url, nil)
			if tc.byteRange != "" {
				request.Header.Set("Range", tc.byteRange)
			}
			response := httptest.NewRecorder()
			a.servePDF(response, request)
			if response.Code != tc.code {
				t.Fatalf("status %d, want %d", response.Code, tc.code)
			}
			if tc.code == 200 || tc.code == 206 {
				if response.Body.String() != tc.body {
					t.Fatalf("body %q", response.Body.String())
				}
				if response.Header().Get("Content-Type") != "application/pdf" {
					t.Fatal("wrong content type")
				}
				if response.Header().Get("Cache-Control") != "no-store" {
					t.Fatal("missing cache control")
				}
			}
		})
	}
	if err := os.WriteFile(path, []byte("changed"), 0600); err != nil {
		t.Fatal(err)
	}
	response := httptest.NewRecorder()
	a.servePDF(response, httptest.NewRequest(http.MethodGet, "/document/chosen", nil))
	if response.Code != 422 {
		t.Fatal("changed file accepted")
	}
	a.path = filepath.Join(t.TempDir(), "missing.pdf")
	response = httptest.NewRecorder()
	a.servePDF(response, httptest.NewRequest(http.MethodGet, "/document/chosen", nil))
	if response.Code != 404 || !strings.Contains(response.Body.String(), "disponible") {
		t.Fatal("missing file not handled")
	}
}

func TestNoDocumentIsExposedInitially(t *testing.T) {
	response := httptest.NewRecorder()
	NewApp().servePDF(response, httptest.NewRequest("GET", "/document/", nil))
	if response.Code != 404 {
		t.Fatal("empty token accepted")
	}
}

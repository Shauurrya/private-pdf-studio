# Contributing to Private PDF Studio

First off, thank you for considering contributing to Private PDF Studio! It's people like you that make Private PDF Studio such a great tool.

---

## Code of Conduct

This project and everyone participating in it is governed by a Code of Conduct. By participating, you are expected to uphold this code. Please report unacceptable behavior to the maintainers.

---

## How Can I Contribute?

### Reporting Bugs

Before creating bug reports, please check the [issues list](https://github.com/yourusername/private-pdf-studio/issues) as you might find out that you don't need to create one. When you are creating a bug report, please include as many details as possible:

* **Use a clear and descriptive title**
* **Describe the exact steps which reproduce the problem**
* **Provide specific examples to demonstrate the steps**
* **Describe the behavior you observed after following the steps**
* **Explain which behavior you expected to see instead and why**
* **Include screenshots and animated GIFs if possible**
* **Include your environment details** (OS, browser, version)

### Suggesting Enhancements

Enhancement suggestions are tracked as [GitHub issues](https://github.com/yourusername/private-pdf-studio/issues). Create an issue and provide the following information:

* **Use a clear and descriptive title**
* **Provide a step-by-step description of the suggested enhancement**
* **Provide specific examples to demonstrate the steps**
* **Describe the current behavior and expected behavior**
* **Explain why this enhancement would be useful**

### Pull Requests

* Fill in the required template
* Follow the JavaScript/TypeScript styleguides
* Include appropriate test cases
* End all files with a newline
* Avoid platform-specific code

---

## Development Setup

### Prerequisites
- Node.js 20.0.0 or higher
- npm 9.0.0 or higher
- Git

### Getting Started

1. **Fork and clone the repository**
   ```bash
   git clone https://github.com/yourusername/private-pdf-studio.git
   cd private-pdf-studio
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Start development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

4. **Create a branch for your changes**
   ```bash
   git checkout -b feature/your-feature-name
   ```

---

## Development Workflow

### Running Tests
```bash
# Run tests once
npm run test

# Run tests in watch mode
npm run test:watch

# Run tests with UI
npm run test:ui

# Generate coverage report
npm run test:coverage
```

### Linting and Type Checking
```bash
# Lint code
npm run lint

# Type check
npm run typecheck
```

### Building for Production
```bash
# Build for web
npm run build

# Export as static files
npm run export:static

# Build for Android
npm run android:release
```

---

## Styleguides

### Git Commit Messages

* Use the present tense ("Add feature" not "Added feature")
* Use the imperative mood ("Move cursor to..." not "Moves cursor to...")
* Limit the first line to 72 characters or less
* Reference issues and pull requests liberally after the first line
* Example:
  ```
  Add PDF merge functionality
  
  - Implement merge algorithm
  - Add UI controls for merge
  - Fixes #123
  ```

### JavaScript/TypeScript Styleguide

* Use 2 spaces for indentation
* Use semicolons
* Use const/let instead of var
* Use arrow functions when appropriate
* Follow the existing code style in the repository

### React Component Styleguide

* Use functional components with hooks
* Use prop drilling sparingly; prefer context or state management
* Add prop types or TypeScript interfaces
* Keep components small and focused
* Use meaningful component names

---

## Project Structure

```
private-pdf-studio/
├── src/
│   ├── app/          # Next.js app directory
│   ├── components/   # React components
│   ├── hooks/        # Custom React hooks
│   ├── lib/          # Utility functions
│   ├── stores/       # Zustand state management
│   └── types/        # TypeScript type definitions
├── public/           # Static assets
├── android/          # Capacitor Android project
├── scripts/          # Build and utility scripts
└── tests/            # Test files
```

---

## Testing

* Write tests for new features
* Ensure all tests pass before submitting a pull request
* Aim for >80% code coverage
* Use descriptive test names that explain what is being tested

Example test:
```typescript
describe('PDF Editor', () => {
  it('should add a text annotation to a PDF', () => {
    // test implementation
  });
});
```

---

## Documentation

* Update README.md if you change functionality
* Add comments for complex logic
* Document new APIs or features
* Update INSTALLATION.md if setup changes

---

## Additional Notes

### Issue and Pull Request Labels

* `bug` - Something isn't working
* `enhancement` - New feature or request
* `documentation` - Improvements or additions to documentation
* `good first issue` - Good for newcomers
* `help wanted` - Extra attention is needed
* `question` - Further information is requested
* `wontfix` - This will not be worked on

### Recognition

Contributors will be recognized in:
* README.md contributors section
* GitHub contributors page
* Release notes for significant contributions

---

## Questions?

Feel free to ask questions by creating an issue or starting a discussion in the repository. We're here to help!

---

Thank you for contributing to Private PDF Studio! 🎉

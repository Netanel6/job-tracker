import type { Board } from '@/feature/tracker/domain/Board';
export const board: Board = {
  ownerEmail: 'owner@example.test',
  connected: true,
  resumes: [{ id: 'engineering', file: 'resume.pdf', libraryId: 'fixture' }],
  openings: [
    {
      id: 'opening',
      company: 'Example',
      role: 'Developer',
      track: 'tech',
      location: 'Remote',
      cv: 'engineering',
      fit: 'Fit',
      gap: 'Check',
      url: 'https://example.test/job',
      source: 'Employer',
      portfolio: false,
      checkDuplicate: false,
    },
  ],
  applications: [
    {
      id: 'application',
      company: 'Employer',
      role: 'Engineer',
      track: 'tech',
      status: 'receipt',
      origin: 'אתר החברה',
      date: '3.12',
      resume: null,
      summary: 'Details',
      salary: '',
      links: [],
    },
  ],
  statuses: {},
};

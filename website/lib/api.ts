export type User = {
  _id: string;
  name: string;
  email: string;
  phone?: string | null;
  userType: "Donor" | "Hospital" | "Patient" | "Organization";
  city: string;
  state: string | null;
  postalCode: string | null;
  status: string;
  available: boolean;
  availabilityConfirmedAt: string | null;
  locationShared: boolean;
  latitude: string | null;
  longitude: string | null;
  isAdmin?: boolean;
  eligibilityConfirmedAt?: string | null;
  lastDonationAt?: string | null;
};

export type DonorMatch = {
  displayName: string;
  bloodGroup: string;
  city: string;
  state: string | null;
  distanceKm: number | null;
};

export type BloodRequest = {
  id: string;
  patientName: string;
  phone?: string;
  units: string;
  date: string;
  time: string;
  bloodGroup: string;
  location: string;
  state: string | null;
  postalCode: string | null;
  status: string;
  expiresAt: string;
  createdAt: string;
  responseStatus?: "interested" | "accepted" | "declined" | null;
};

export type RequestResponse = {
  id: string;
  requestId: string;
  status: "interested" | "accepted" | "declined";
  requestStatus: string;
  bloodGroup: string;
  location: string;
  donorName: string;
  donorBloodGroup: string;
  donorCity: string;
  donorPhone: string | null;
  createdAt: string;
};

export type Notification = {
  id: string;
  requestId: string | null;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
};

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
    cache: "no-store",
  });
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new ApiError(
      response.ok
        ? "The API returned an unexpected response."
        : `The API request failed (${response.status}).`,
      response.status,
    );
  }
  const result = (await response.json()) as T & { message?: string };
  if (!response.ok) {
    throw new ApiError(result.message ?? "The request could not be completed.", response.status);
  }
  return result;
}

export type ApproximateLocation = { lat: number; lng: number };

export function getApproximateLocation(): Promise<ApproximateLocation> {
  if (!navigator.geolocation) {
    return Promise.reject(new Error("Location services are not available in this browser."));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          lat: Math.round(coords.latitude * 100) / 100,
          lng: Math.round(coords.longitude * 100) / 100,
        }),
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? "Location permission was not granted. You can search by state instead."
            : error.code === error.TIMEOUT
              ? "Location lookup timed out. Please try again or search by state."
              : "Your approximate location could not be determined.";
        reject(new Error(message));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  });
}

export const INDIA_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
] as const;

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

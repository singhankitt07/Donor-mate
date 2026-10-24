from compatibility import BLOOD_COMPATIBILITY
from utils import haversine

class BloodMatcher:
    def calculate_score(self, donor, receiver):
        exact_match = donor.blood_group == receiver.required_blood
        blood_score = 100 if exact_match else 80
        
        distance = haversine(*donor.location, *receiver.location)
        proximity_score = max(0, 100 - (distance / receiver.preferred_distance) * 100)
        
        weights = {
            'High':   {'blood': 0.3, 'proximity': 0.4, 'success': 0.2, 'response': 0.1},
            'Medium': {'blood': 0.4, 'proximity': 0.3, 'success': 0.2, 'response': 0.1},
            'Low':    {'blood': 0.5, 'proximity': 0.2, 'success': 0.2, 'response': 0.1}
        }
        
        w = weights.get(receiver.urgency, weights['Low'])
        
        response_component = 100 - (donor.response_time / 120.0) * 100
        if response_component < 0:
            response_component = 0
        
        score = (blood_score * w['blood'] +
                 proximity_score * w['proximity'] +
                 donor.success_rate * w['success'] +
                 response_component * w['response'])
        return score

    def find_matches(self, receiver, donors, top_n=5):
        eligible = []
        for donor in donors:
            if (donor.availability and
                donor.is_eligible() and
                donor.blood_group in BLOOD_COMPATIBILITY.get(receiver.required_blood, [])):

                distance = haversine(*donor.location, *receiver.location)
                if distance <= receiver.preferred_distance:
                    score = self.calculate_score(donor, receiver)
                    eligible.append((score, donor))
        
        eligible.sort(reverse=True, key=lambda x: x[0])
        return eligible[:top_n]
